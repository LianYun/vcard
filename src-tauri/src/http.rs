use std::{collections::HashMap, sync::Mutex, time::Duration};
use tokio::sync::watch;

#[derive(Default)]
pub struct HttpState(Mutex<HashMap<String, watch::Sender<bool>>>);

// Register before dispatch so cancellation cannot overtake request startup.
#[tauri::command]
pub fn prepare_model_request(id: String, state: tauri::State<'_, HttpState>) -> Result<(), String> {
    let mut requests = state.0.lock().map_err(|_| "请求状态不可用")?;
    if requests.contains_key(&id) {
        return Err("请求已存在".into());
    }
    requests.insert(id, watch::channel(false).0);
    Ok(())
}

#[tauri::command]
pub fn cancel_model_request(id: String, state: tauri::State<'_, HttpState>) {
    if let Ok(mut requests) = state.0.lock() {
        if let Some(sender) = requests.remove(&id) {
            sender.send_replace(true);
        }
    }
}

#[derive(serde::Serialize)]
pub struct HttpResponse {
    status: u16,
    retry_after: Option<String>,
    body: String,
}

fn network_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "API 请求超时，请重试".into()
    } else if error.is_connect() {
        "无法连接模型服务，请检查网络、代理及 API 地址".into()
    } else {
        "模型网络请求失败，请检查网络或服务状态".into()
    }
}

async fn post(
    url: String,
    headers: HashMap<String, String>,
    body: String,
) -> Result<HttpResponse, String> {
    let url = reqwest::Url::parse(&url).map_err(|_| "API 地址无效")?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("API 地址必须使用 HTTP 或 HTTPS".into());
    }
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(network_error)?;
    let mut request = client.post(url);
    for (key, value) in headers {
        request = request.header(key, value);
    }
    let response = request.body(body).send().await.map_err(network_error)?;
    let status = response.status().as_u16();
    let retry_after = response.headers().get("retry-after").and_then(|v| v.to_str().ok()).map(str::to_owned);
    let body = response.text().await.map_err(network_error)?;
    Ok(HttpResponse { status, body, retry_after })
}

#[tauri::command]
pub async fn model_request(
    id: String,
    url: String,
    headers: HashMap<String, String>,
    body: String,
    state: tauri::State<'_, HttpState>,
) -> Result<HttpResponse, String> {
    let mut cancelled = state
        .0
        .lock()
        .map_err(|_| "请求状态不可用")?
        .get(&id)
        .ok_or("请求已取消")?
        .subscribe();
    let result = tokio::select! {
        biased;
        _ = cancelled.changed() => Err("请求已取消".into()),
        result = post(url, headers, body) => result,
    };
    if let Ok(mut requests) = state.0.lock() {
        requests.remove(&id);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[tokio::test]
    async fn preserves_http_error_without_cors_headers() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buffer = [0; 4096];
            let count = stream.read(&mut buffer).unwrap();
            let request = String::from_utf8_lossy(&buffer[..count]);
            assert!(request.starts_with("POST /chat/completions"));
            assert!(request.to_ascii_lowercase().contains("authorization: bearer fixture"));
            stream.write_all(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 6\r\nConnection: close\r\n\r\ndenied").unwrap();
        });
        let response = post(
            format!("http://{address}/chat/completions"),
            HashMap::from([("Authorization".into(), "Bearer fixture".into())]),
            "{}".into(),
        )
        .await
        .unwrap();
        assert_eq!(response.status, 401);
        assert_eq!(response.body, "denied");
        server.join().unwrap();
    }

    #[tokio::test]
    async fn rejects_non_http_urls() {
        assert!(
            post("file:///tmp/example".into(), HashMap::new(), String::new())
                .await
                .is_err()
        );
    }
}
