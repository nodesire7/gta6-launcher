use std::{error::Error, io};

pub(crate) fn download_error(name: &str, error: &(dyn Error + 'static)) -> anyhow::Error {
    anyhow::anyhow!("Could not download {name}. {}", transfer_problem(error))
}

// Classify causes without sending network details or URL parameters to the UI.
fn transfer_problem(error: &(dyn Error + 'static)) -> String {
    let mut cause = Some(error);
    let mut connection = false;
    while let Some(err) = cause {
        if let Some(request) = err.downcast_ref::<reqwest::Error>() {
            if let Some(code) = request.status() {
                return format!("HTTP error {}.", code.as_u16());
            }
            if request.is_timeout() {
                return "Connection timed out.".into();
            }
            connection |= request.is_connect();
        } else {
            if let Some(error) = err.downcast_ref::<io::Error>() {
                if error.kind() == io::ErrorKind::TimedOut {
                    return "Connection timed out.".into();
                }
                // A blocking body read wraps the reqwest error in an io::Error.
                // io::Error::source() skips that inner error itself.
                if let Some(inner) = error.get_ref() {
                    cause = Some(inner);
                    continue;
                }
            }
            let text = err.to_string().to_ascii_lowercase();
            if text.contains("invalidcontenttype") || text.contains("corrupt message") {
                return "Check whether your network filter or antivirus is blocking the secure connection.".into();
            }
            if text.contains("certificate") || text.contains("unknownissuer") {
                return "Certificate verification failed.".into();
            }
            if text.contains("dns") || text.contains("failed to lookup address") {
                return "DNS lookup failed.".into();
            }
        }
        cause = err.source();
    }
    if connection {
        "Connection failed."
    } else {
        "Network request failed."
    }
    .into()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECURE_CONNECTION: &str =
        "Check whether your network filter or antivirus is blocking the secure connection.";

    #[test]
    fn plaintext_responses_have_a_distinct_actionable_reason() {
        for cause in [
            "received corrupt message of type InvalidContentType",
            "InvalidContentType",
            "received CORRUPT MESSAGE",
        ] {
            let error = io::Error::other(io::Error::other(cause));
            assert_eq!(transfer_problem(&error), SECURE_CONNECTION);
        }
    }

    #[test]
    fn existing_transfer_reasons_are_preserved() {
        for (cause, reason) in [
            (
                "invalid peer certificate",
                "Certificate verification failed.",
            ),
            ("UnknownIssuer", "Certificate verification failed."),
            ("DNS error for private-host", "DNS lookup failed."),
            ("failed to lookup address", "DNS lookup failed."),
            ("transport details", "Network request failed."),
        ] {
            let error = io::Error::other(io::Error::other(cause));
            assert_eq!(transfer_problem(&error), reason);
        }
        let error = io::Error::other(io::Error::from(io::ErrorKind::TimedOut));
        assert_eq!(transfer_problem(&error), "Connection timed out.");
    }
}
