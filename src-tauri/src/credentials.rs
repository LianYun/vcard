const SERVICE: &str = "com.vibeword.app.providers";

fn validate_account(account: &str) -> Result<(), String> {
    if account.eq_ignore_ascii_case("nuci-plan-vault") || account.len() > 128
        || !account
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("无效的服务 ID".into());
    }
    Ok(())
}

#[cfg(not(target_os = "linux"))]
#[tauri::command]
pub fn provider_secret(account: String, record: Option<String>) -> Result<String, String> {
    validate_account(&account)?;
    platform(&account, record.as_deref())
}

#[cfg(target_os = "linux")]
#[tauri::command]
pub fn provider_secret(db: tauri::State<crate::db::DbState>, account: String, record: Option<String>) -> Result<String, String> {
    validate_account(&account)?;
    let key = format!("{SERVICE}/{account}");
    if let Some(value) = record {
        crate::db::set_setting(db, key, value.clone())?;
        Ok(value)
    } else {
        Ok(crate::db::get_setting(db, key)?.unwrap_or_default())
    }
}

#[cfg(target_os = "macos")]
pub(crate) fn platform(account: &str, record: Option<&str>) -> Result<String, String> {
    use security_framework::passwords::{get_generic_password, set_generic_password};
    if let Some(value) = record {
        set_generic_password(SERVICE, account, value.as_bytes()).map_err(|_| "无法写入钥匙串")?;
        return Ok(value.to_owned());
    }
    match get_generic_password(SERVICE, account) {
        Ok(data) => String::from_utf8(data).map_err(|_| "凭据格式无效".into()),
        Err(e) if e.code() == -25300 => Ok(String::new()),
        Err(_) => Err("无法读取钥匙串".into()),
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn platform(account: &str, record: Option<&str>) -> Result<String, String> {
    use windows_sys::Win32::{
        Foundation::{GetLastError, ERROR_NOT_FOUND},
        Security::Credentials::*,
    };
    let mut target: Vec<u16> = format!("{SERVICE}/{account}")
        .encode_utf16()
        .chain(Some(0))
        .collect();
    unsafe {
        if let Some(value) = record {
            let mut cred: CREDENTIALW = std::mem::zeroed();
            cred.Type = CRED_TYPE_GENERIC;
            cred.TargetName = target.as_mut_ptr();
            cred.Persist = CRED_PERSIST_LOCAL_MACHINE;
            cred.CredentialBlob = value.as_ptr() as *mut _;
            cred.CredentialBlobSize = value.len() as u32;
            if CredWriteW(&cred, 0) == 0 {
                return Err("无法保存 Windows 凭据".into());
            }
        }
        let mut ptr = std::ptr::null_mut();
        if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut ptr) == 0 {
            return if GetLastError() == ERROR_NOT_FOUND {
                Ok(String::new())
            } else {
                Err("无法读取 Windows 凭据".into())
            };
        }
        let bytes =
            std::slice::from_raw_parts((*ptr).CredentialBlob, (*ptr).CredentialBlobSize as usize)
                .to_vec();
        CredFree(ptr.cast());
        String::from_utf8(bytes).map_err(|_| "凭据格式无效".into())
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(crate) fn platform(_: &str, _: Option<&str>) -> Result<String, String> {
    Err("本机凭据存储暂不支持此平台".into())
}
