// Public-client OAuth for Sign in with ChatGPT. Tokens only cross the network
// to OpenAI's fixed endpoints; they are never sent over WebView IPC.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use reqwest::{Client, Url};
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
    signature,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    sync::oneshot,
};

type Result<T> = std::result::Result<T, String>;
const API: &str = "https://api.openai.com/v1";
const ISSUER: &str = "https://auth.openai.com";
const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
const PLAN: &str = "chatgpt.tokens.use.direct";

#[derive(Default)]
pub struct Requests {
    session: tokio::sync::Mutex<()>,
    active: Mutex<HashMap<String, oneshot::Sender<()>>>,
}
#[derive(Serialize, Deserialize)]
struct Session {
    client_id: String,
    subject: String,
    access: String,
    refresh: String,
    expires: u64,
}
fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "无法生成安全随机数")?;
    Ok(bytes)
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn atomic(dir: &Path, name: &str, data: &[u8]) -> Result<()> {
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|_| "无法创建授权文件")?;
    file.write_all(data)
        .and_then(|_| file.as_file().sync_all())
        .map_err(|_| "授权文件写入失败")?;
    file.persist(dir.join(name))
        .map_err(|_| "无法保存授权文件")?;
    Ok(())
}
fn vault_key(create: bool) -> Result<aead::LessSafeKey> {
    let mut value = crate::credentials::platform("nuci-plan-vault", None)?;
    if value.is_empty() && create {
        value =
            crate::credentials::platform("nuci-plan-vault", Some(&B64.encode(random::<32>()?)))?;
    }
    let bytes = B64.decode(value).map_err(|_| "本机授权密钥无效")?;
    Ok(aead::LessSafeKey::new(
        aead::UnboundKey::new(&aead::AES_256_GCM, &bytes).map_err(|_| "本机授权密钥不可用")?,
    ))
}
fn load(dir: &Path) -> Result<Option<Session>> {
    let mut bytes = match std::fs::read(dir.join("plan.session")) {
        Ok(v) => v,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("无法读取授权".into()),
    };
    let nonce = bytes.get(..12).ok_or("授权文件无效")?.try_into().unwrap();
    let plain = vault_key(false)?
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::empty(),
            &mut bytes[12..],
        )
        .map_err(|_| "请重新登录 ChatGPT")?;
    serde_json::from_slice(plain)
        .map(Some)
        .map_err(|_| "授权记录无效".into())
}
fn save(dir: &Path, s: &Session) -> Result<()> {
    let nonce = random::<12>()?;
    let mut data = serde_json::to_vec(s).map_err(|_| "授权格式无效")?;
    vault_key(true)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::empty(),
            &mut data,
        )
        .map_err(|_| "无法保护授权")?;
    atomic(dir, "plan.session", &[nonce.as_slice(), &data].concat())
}
fn host_id(dir: &Path) -> Result<String> {
    let path = dir.join("host-id");
    if path.exists() {
        return std::fs::read_to_string(path).map_err(|_| "无法读取设备标识".into());
    }
    let id = uuid::Uuid::new_v4().urn().to_string();
    atomic(dir, "host-id", id.as_bytes())?;
    Ok(id)
}
fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("ChatGPT 响应缺少 {k}"))
}
fn classify(code: &str) -> String {
    match code {
        "subscription_sharing_usage_limit_exceeded"
        | "subscription_sharing_usage_unavailable"
        | "rate_limit_exceeded" => "quota",
        "content_policy_violation" | "content_filter" => "policy",
        "invalid_grant" | "invalid_token" => "unauthorized",
        _ => "ChatGPT 请求失败",
    }
    .into()
}
async fn response(
    r: std::result::Result<reqwest::Response, reqwest::Error>,
) -> Result<reqwest::Response> {
    let r = r.map_err(|_| "无法连接 ChatGPT 服务")?;
    let status = r.status();
    if status.is_success() {
        return Ok(r);
    }
    if status.as_u16() == 401 {
        return Err("unauthorized".into());
    }
    if status.as_u16() == 429 {
        return Err("quota".into());
    }
    let v: Value = serde_json::from_str(&r.text().await.unwrap_or_default()).unwrap_or_default();
    let reason = classify(
        v["error"]["code"]
            .as_str()
            .or(v["error"].as_str())
            .unwrap_or(""),
    );
    if reason == "ChatGPT 请求失败" {
        Err(format!("{reason} (HTTP {})", status.as_u16()))
    } else {
        Err(reason)
    }
}
async fn json_response(r: std::result::Result<reqwest::Response, reqwest::Error>) -> Result<Value> {
    let body = response(r)
        .await?
        .bytes()
        .await
        .map_err(|_| "ChatGPT 响应读取失败")?;
    serde_json::from_slice(&body).map_err(|_| "ChatGPT 响应格式无效".into())
}
async fn tokens(client: &Client, fields: &[(&str, &str)]) -> Result<Value> {
    let body = url_form(fields);
    json_response(
        client
            .post(TOKEN)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await,
    )
    .await
}
fn url_form(fields: &[(&str, &str)]) -> String {
    let mut u = Url::parse("https://localhost").unwrap();
    u.query_pairs_mut().extend_pairs(fields.iter().copied());
    u.query().unwrap_or("").to_owned()
}
fn decode_part(s: &str) -> Result<Value> {
    serde_json::from_slice(&B64.decode(s).map_err(|_| "身份令牌无效")?)
        .map_err(|_| "身份令牌无效".into())
}
async fn verify_identity(client: &Client, id_token: &str, id: &str, nonce: &str) -> Result<String> {
    let parts: Vec<_> = id_token.split('.').collect();
    if parts.len() != 3 {
        return Err("身份令牌无效".into());
    }
    let header = decode_part(parts[0])?;
    if header["alg"] != "RS256" {
        return Err("身份签名算法无效".into());
    }
    let kid = field(&header, "kid")?;
    let keys = json_response(
        client
            .get(format!("{ISSUER}/.well-known/jwks.json"))
            .send()
            .await,
    )
    .await?;
    let jwk = keys["keys"]
        .as_array()
        .and_then(|keys| keys.iter().find(|k| k["kid"] == kid && k["kty"] == "RSA"))
        .ok_or("身份签名密钥无效")?;
    let decode = |s: &str| B64.decode(s).map_err(|_| "身份签名编码无效");
    let key = signature::RsaPublicKeyComponents {
        n: decode(field(jwk, "n")?)?,
        e: decode(field(jwk, "e")?)?,
    };
    key.verify(
        &signature::RSA_PKCS1_2048_8192_SHA256,
        format!("{}.{}", parts[0], parts[1]).as_bytes(),
        &decode(parts[2])?,
    )
    .map_err(|_| "身份签名验证失败")?;
    let claims = decode_part(parts[1])?;
    let audience = &claims["aud"];
    let valid_aud = audience == id
        || audience
            .as_array()
            .is_some_and(|a| a.iter().any(|v| v == id) && (a.len() == 1 || claims["azp"] == id));
    if claims["iss"] != ISSUER
        || !valid_aud
        || claims["nonce"] != nonce
        || claims["exp"].as_u64().unwrap_or(0) <= now()
    {
        return Err("身份令牌验证失败".into());
    }
    Ok(field(&claims, "sub")?.to_owned())
}
fn check_scope(v: &Value) -> Result<()> {
    if field(v, "scope")?.split_whitespace().any(|s| s == PLAN) {
        Ok(())
    } else {
        Err("请授权 Nuci 使用 ChatGPT 套餐".into())
    }
}
async fn login(dir: &Path, client: &Client) -> Result<()> {
    let prior = load(dir)?;
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|_| "无法启动本机授权回调")?;
    let redirect = format!(
        "http://{}/auth/callback",
        listener.local_addr().map_err(|_| "回调地址无效")?
    );
    let state = B64.encode(random::<32>()?);
    let nonce = B64.encode(random::<32>()?);
    let verifier = B64.encode(random::<32>()?);
    let mut url = Url::parse("https://auth.openai.com/api/accounts/authorize").unwrap();
    let id = prior
        .as_ref()
        .map(|s| s.client_id.as_str())
        .unwrap_or("dynamic_agent_client");
    url.query_pairs_mut().extend_pairs([
        ("client_id", id),
        ("ext_agent_host_id", &host_id(dir)?),
        ("response_type", "code"),
        ("redirect_uri", &redirect),
        (
            "scope",
            "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
        ),
        ("resource", API),
        ("state", &state),
        ("nonce", &nonce),
        ("code_challenge_method", "S256"),
        (
            "code_challenge",
            &B64.encode(Sha256::digest(verifier.as_bytes())),
        ),
    ]);
    if prior.is_none() {
        url.query_pairs_mut().append_pair("agent_name_hint", "Nuci");
    }
    crate::browser::open_system_browser(&url).map_err(|_| "无法打开系统浏览器")?;
    let (code, issued) = loop {
        let (mut socket, _) = listener.accept().await.map_err(|_| "回调失败")?;
        let mut line = String::new();
        if !matches!(
            tokio::time::timeout(
                Duration::from_secs(2),
                BufReader::new((&mut socket).take(16384)).read_line(&mut line)
            )
            .await,
            Ok(Ok(_))
        ) {
            continue;
        }
        let mut words = line.split_whitespace();
        if words.next() != Some("GET") {
            continue;
        }
        let Some(target) = words.next() else { continue };
        let Ok(u) = Url::parse(&format!("http://127.0.0.1{target}")) else {
            continue;
        };
        let q: HashMap<_, _> = u.query_pairs().into_owned().collect();
        if u.path() != "/auth/callback" || q.get("state") != Some(&state) {
            continue;
        }
        let _=socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nConnection: close\r\n\r\nReturn to Nuci to see the authorization result.").await;
        if q.contains_key("error") {
            return Err("ChatGPT 授权未完成".into());
        }
        let issued = q.get("client_id").map(String::as_str).unwrap_or(id);
        if issued == "dynamic_agent_client" || issued.is_empty() || prior.is_some() && issued != id
        {
            return Err("OAuth 客户端标识无效".into());
        }
        break (
            q.get("code").ok_or("缺少授权码")?.clone(),
            issued.to_owned(),
        );
    };
    let v = tokens(
        client,
        &[
            ("grant_type", "authorization_code"),
            ("client_id", &issued),
            ("code", &code),
            ("code_verifier", &verifier),
            ("redirect_uri", &redirect),
            ("resource", API),
        ],
    )
    .await?;
    check_scope(&v)?;
    let subject = verify_identity(client, field(&v, "id_token")?, &issued, &nonce).await?;
    if prior.is_some_and(|s| s.subject != subject) {
        return Err("ChatGPT 账号不匹配".into());
    }
    save(
        dir,
        &Session {
            client_id: issued,
            subject,
            access: field(&v, "access_token")?.into(),
            refresh: field(&v, "refresh_token")?.into(),
            expires: now() + v["expires_in"].as_u64().unwrap_or(3600),
        },
    )
}
async fn access(dir: &Path, client: &Client, rejected: Option<&str>) -> Result<String> {
    let mut s = load(dir)?.ok_or("unauthorized")?;
    if s.expires <= now() + 60 || rejected == Some(&s.access) {
        let v = tokens(
            client,
            &[
                ("grant_type", "refresh_token"),
                ("refresh_token", &s.refresh),
                ("client_id", &s.client_id),
                ("resource", API),
            ],
        )
        .await?;
        if v.get("scope").is_some() {
            check_scope(&v)?
        }
        s.access = field(&v, "access_token")?.into();
        if let Some(fresh) = v["refresh_token"].as_str() {
            s.refresh = fresh.into()
        }
        s.expires = now() + v["expires_in"].as_u64().unwrap_or(3600);
        save(dir, &s)?;
    }
    Ok(s.access)
}
fn request_body(model: &str, messages: &[Value]) -> Result<Value> {
    let mut instructions = Vec::new();
    let mut input = Vec::new();
    for m in messages {
        if m["role"] == "system" {
            instructions.push(field(m, "content")?);
            continue;
        }
        let content = if let Some(text) = m["content"].as_str() {
            json!([{"type":"input_text","text":text}])
        } else {
            let mut parts = Vec::new();
            for p in m["content"].as_array().ok_or("消息格式无效")? {
                parts.push(match field(p, "type")? {
                    "text" => json!({"type":"input_text","text":field(p,"text")?}),
                    "image_url" => {
                        json!({"type":"input_image","image_url":field(&p["image_url"],"url")?})
                    }
                    _ => return Err("消息类型无效".into()),
                })
            }
            Value::Array(parts)
        };
        input.push(json!({"role":m["role"],"content":content}));
    }
    Ok(
        json!({"model":model,"instructions":instructions.join("\n"),"input":input,"stream":true,"store":false}),
    )
}
fn parse_stream(text: &str) -> Result<String> {
    for block in text.replace("\r\n", "\n").split("\n\n") {
        let data = block
            .lines()
            .filter_map(|l| l.strip_prefix("data:").map(str::trim_start))
            .collect::<Vec<_>>()
            .join("\n");
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        let v: Value = serde_json::from_str(&data).map_err(|_| "模型流格式无效")?;
        match v["type"].as_str() {
            Some("response.failed" | "error") => {
                return Err(classify(
                    v.pointer("/response/error/code")
                        .or(v.get("code"))
                        .and_then(Value::as_str)
                        .unwrap_or(""),
                ))
            }
            Some("response.refusal.delta") => return Err("policy".into()),
            Some("response.completed") => {
                let mut answer = String::new();
                for item in v["response"]["output"].as_array().ok_or("模型输出为空")? {
                    if item["type"] != "message" {
                        continue;
                    }
                    for part in item["content"].as_array().ok_or("模型输出无效")? {
                        if part["type"] == "refusal" {
                            return Err("policy".into());
                        }
                        if part["type"] == "output_text" {
                            answer.push_str(field(part, "text")?)
                        }
                    }
                }
                return if answer.trim().is_empty() {
                    Err("模型输出为空".into())
                } else {
                    Ok(answer)
                };
            }
            _ => {}
        }
    }
    Err("模型响应未完成".into())
}
async fn operation(
    dir: PathBuf,
    state: &Requests,
    action: &str,
    model: Option<String>,
    messages: Option<Vec<Value>>,
) -> Result<Value> {
    std::fs::create_dir_all(&dir).map_err(|_| "无法创建授权目录")?;
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|_| "无法创建网络客户端")?;
    let lock = state.session.lock().await;
    match action {
        "login" => {
            login(&dir, &client).await?;
            return Ok(Value::Null);
        }
        "logout" => {
            match std::fs::remove_file(dir.join("plan.session")) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => return Err("退出失败".into()),
            };
            return Ok(Value::Null);
        }
        "models" | "generate" => {}
        _ => return Err("未知操作".into()),
    }
    let mut token = access(&dir, &client, None).await?;
    drop(lock);
    let make_request = || -> Result<reqwest::RequestBuilder> {
        if action == "models" {
            Ok(client.get(format!("{API}/models")))
        } else {
            let body = request_body(
                model.as_deref().ok_or("缺少模型")?,
                messages.as_deref().ok_or("缺少输入")?,
            )?;
            Ok(client
                .post(format!("{API}/responses"))
                .header("Content-Type", "application/json")
                .header("Accept", "text/event-stream")
                .body(body.to_string()))
        }
    };
    let mut res = make_request()?.bearer_auth(&token).send().await;
    if res.as_ref().is_ok_and(|r| r.status().as_u16() == 401) {
        let _lock = state.session.lock().await;
        token = access(&dir, &client, Some(&token)).await?;
        drop(_lock);
        res = make_request()?.bearer_auth(token).send().await;
    }
    if action == "models" {
        let v = json_response(res).await?;
        return decode_models(&v);
    }
    let mut res = response(res).await?;
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "模型响应中断")? {
        if bytes.len() + chunk.len() > 32 * 1024 * 1024 {
            return Err("模型响应过大".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    parse_stream(std::str::from_utf8(&bytes).map_err(|_| "模型响应格式无效")?).map(Value::String)
}
fn decode_models(response: &Value) -> Result<Value> {
    let data = response["data"].as_array().ok_or("模型目录无效")?;
    let mut models = Vec::new();
    for entry in data {
        let id = entry["id"].as_str().ok_or("模型目录无效")?;
        models.push(json!({ "model": id, "displayName": id }));
    }
    Ok(Value::Array(models))
}

#[test]
fn decodes_v1_models_response() {
    let response = json!({"object":"list","data":[{"id":"fixture-model","object":"model","created":123,"owned_by":"fixture"}]});
    assert_eq!(decode_models(&response).unwrap()[0]["model"], "fixture-model");
}
#[tauri::command]
pub async fn chatgpt_action(
    app: tauri::AppHandle,
    state: tauri::State<'_, Requests>,
    action: String,
    id: String,
    model: Option<String>,
    messages: Option<Vec<Value>>,
) -> Result<Value> {
    let supported = cfg!(any(target_os = "macos", target_os = "windows"));
    if action == "supported" {
        return Ok(Value::Bool(supported));
    }
    if !supported {
        return Err("当前平台不可用".into());
    }
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "应用目录不可用")?
        .join("chatgpt-plan");
    let (tx, rx) = oneshot::channel();
    state.active.lock().unwrap().insert(id.clone(), tx);
    let result = tokio::select! {_=rx=>Err("已取消".into()),v=tokio::time::timeout(Duration::from_secs(if action=="login"{300}else{180}),operation(dir,&state,&action,model,messages))=>v.unwrap_or_else(|_|Err("ChatGPT 请求超时".into()))};
    state.active.lock().unwrap().remove(&id);
    result
}
#[tauri::command]
pub fn chatgpt_cancel(id: String, state: tauri::State<'_, Requests>) {
    if let Some(tx) = state.active.lock().unwrap().remove(&id) {
        let _ = tx.send(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn plan_request() {
        let b=request_body("model",&[json!({"role":"system","content":"rules"}),json!({"role":"user","content":[{"type":"image_url","image_url":{"url":"data:image/png;base64,AA=="}}]})]).unwrap();
        assert_eq!(b["store"], false);
        assert_eq!(b["stream"], true);
        assert_eq!(b["instructions"], "rules");
        assert_eq!(b["input"][0]["content"][0]["type"], "input_image");
    }
    #[test]
    fn completion_or_failure() {
        assert_eq!(parse_stream("data: {\"type\":\"response.completed\",\"response\":{\"output\":[{\"type\":\"message\",\"content\":[{\"type\":\"output_text\",\"text\":\"card\"}]}]}}\n\n").unwrap(),"card");
        assert_eq!(parse_stream("data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"subscription_sharing_usage_limit_exceeded\"}}}\n\n").unwrap_err(),"quota");
        assert!(parse_stream("data: [DONE]\n").is_err());
    }
    // Manual acceptance test. Explicitly opting in opens the browser and uses
    // one generation from the consenting account. It never writes a study card.
    #[tokio::test]
    #[ignore = "requires browser consent and ChatGPT plan usage"]
    async fn live_plan_card() {
        let dir = dirs::data_local_dir()
            .unwrap()
            .join("com.vibeword.app/chatgpt-plan");
        let state = Requests::default();
        tokio::time::timeout(
            Duration::from_secs(300),
            operation(dir.clone(), &state, "login", None, None),
        )
        .await
        .unwrap()
        .unwrap();
        let models = operation(dir.clone(), &state, "models", None, None)
            .await
            .unwrap();
        let model = models
            .as_array()
            .unwrap()
            .first()
            .and_then(|m| m["model"].as_str())
            .expect("visible account model");
        let messages = vec![
            json!({"role":"system","content":"Return one JSON object with string fields front and back. The front is the English word and the back is its Chinese translation."}),
            json!({"role":"user","content":"resilient"}),
        ];
        let answer = operation(
            dir,
            &state,
            "generate",
            Some(model.to_owned()),
            Some(messages),
        )
        .await
        .unwrap();
        let card: Value = serde_json::from_str(
            answer
                .as_str()
                .unwrap()
                .trim()
                .trim_start_matches("```json")
                .trim_end_matches("```")
                .trim(),
        )
        .unwrap();
        assert_eq!(card["front"].as_str().unwrap().to_lowercase(), "resilient");
        assert!(!card["back"].as_str().unwrap().is_empty());
        println!("Direct plan generation verified with {model}");
    }
}
