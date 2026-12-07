use std::{io, process::Command};
use tauri::{
    utils::config::FrontendDist, webview::NewWindowResponse, App, Url, WebviewWindowBuilder,
};

pub fn open_system_browser(url: &Url) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    let mut command = Command::new("/usr/bin/open");
    #[cfg(windows)]
    let mut command = {
        let mut command = Command::new("rundll32.exe");
        command.arg("url.dll,FileProtocolHandler");
        command
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut command = Command::new("xdg-open");

    let mut child = command.arg(url.as_str()).spawn()?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

// url::Origin treats the tauri custom scheme as opaque.
fn is_app_url(url: &Url, app_url: &Url) -> bool {
    url.scheme() == app_url.scheme()
        && url.host() == app_url.host()
        && url.port_or_known_default() == app_url.port_or_known_default()
}

fn is_external_web_link(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && url.has_host()
}

fn open_external_web_link(url: &Url) {
    if is_external_web_link(url) {
        if let Err(error) = open_system_browser(url) {
            log::warn!("Could not open the system browser: {error}");
        }
    }
}

pub fn build_main_window(app: &App) -> tauri::Result<()> {
    let window = &app.config().app.windows[0];
    let build = &app.config().build;
    let app_url = if tauri::is_dev() {
        build.dev_url.as_ref()
    } else if let Some(FrontendDist::Url(url)) = build.frontend_dist.as_ref() {
        Some(url)
    } else {
        None
    };
    let app_url = app_url.cloned().unwrap_or_else(|| {
        let origin = if cfg!(windows) || cfg!(target_os = "android") {
            if window.use_https_scheme {
                "https://tauri.localhost"
            } else {
                "http://tauri.localhost"
            }
        } else {
            "tauri://localhost"
        };
        Url::parse(origin).expect("valid Tauri asset origin")
    });

    WebviewWindowBuilder::from_config(app, window)?
        .on_navigation(move |url| {
            if is_app_url(url, &app_url) {
                return true;
            }
            open_external_web_link(url);
            false
        })
        .on_new_window(|url, _| {
            open_external_web_link(&url);
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_bundled_app_origins() {
        for origin in [
            "tauri://localhost",
            "http://tauri.localhost",
            "https://tauri.localhost",
        ] {
            let app_url = Url::parse(origin).unwrap();
            let settings = Url::parse(&format!("{origin}/index.html#settings")).unwrap();
            assert!(is_app_url(&settings, &app_url));
            assert!(!is_app_url(
                &Url::parse("https://www.worldwidewords.org/backissues/qa-fle1.html").unwrap(),
                &app_url
            ));
        }
    }

    #[test]
    fn keeps_the_development_origin_exact() {
        let app_url = Url::parse("http://localhost:5175/").unwrap();
        assert!(is_app_url(
            &Url::parse("http://localhost:5175/#settings").unwrap(),
            &app_url
        ));
        for url in [
            "http://localhost:5176/",
            "https://localhost:5175/",
            "http://localhost.example.com:5175/",
        ] {
            assert!(!is_app_url(&Url::parse(url).unwrap(), &app_url));
        }
    }

    #[test]
    fn opens_only_web_urls_in_the_system_browser() {
        for url in ["https://example.com", "http://example.com"] {
            assert!(is_external_web_link(&Url::parse(url).unwrap()));
        }
        for url in [
            "about:blank",
            "file:///tmp/test.html",
            "data:text/html,test",
            "javascript:void(0)",
            "vibe-media:attachment",
        ] {
            assert!(!is_external_web_link(&Url::parse(url).unwrap()));
        }
    }
}
