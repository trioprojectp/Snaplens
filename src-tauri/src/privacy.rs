//! Hard Local-Only Lock transport gate.
//! Every outbound request (Phase 2 llama.cpp / optional external endpoint) must pass
//! through `verify_endpoint_allowed` *before* DNS resolution or socket creation.

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NetworkGuardError {
    InvalidUrl,
    BlockedByLocalOnlyLock(String),
}

impl std::fmt::Display for NetworkGuardError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidUrl => write!(f, "Invalid endpoint URL"),
            Self::BlockedByLocalOnlyLock(host) => write!(
                f,
                "Blocked outbound request to '{}' because Local-Only Lock is enabled",
                host
            ),
        }
    }
}

pub fn extract_host(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let without_scheme = trimmed
        .strip_prefix("http://")
        .or_else(|| trimmed.strip_prefix("https://"))?;
    let authority = without_scheme.split('/').next()?.split('?').next()?;
    let host_port = authority.rsplit('@').next()?;
    if host_port.starts_with('[') {
        // IPv6 literal like [::1]:8080
        let end = host_port.find(']')?;
        Some(host_port[1..end].to_ascii_lowercase())
    } else {
        Some(host_port.split(':').next()?.to_ascii_lowercase())
    }
}

pub fn is_loopback_host(host: &str) -> bool {
    let h = host.trim().to_ascii_lowercase();
    if h == "localhost" || h == "::1" || h == "0:0:0:0:0:0:0:1" {
        return true;
    }
    if let Ok(ip) = h.parse::<std::net::IpAddr>() {
        return ip.is_loopback();
    }
    false
}

/// Validates whether `url` is allowed given the current `local_only_lock` state.
pub fn verify_endpoint_allowed(url: &str, local_only_lock: bool) -> Result<String, NetworkGuardError> {
    let host = extract_host(url).ok_or(NetworkGuardError::InvalidUrl)?;
    if local_only_lock && !is_loopback_host(&host) {
        return Err(NetworkGuardError::BlockedByLocalOnlyLock(host));
    }
    Ok(host)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_loopback_when_locked() {
        assert!(verify_endpoint_allowed("http://127.0.0.1:8080/v1/chat/completions", true).is_ok());
        assert!(verify_endpoint_allowed("http://localhost:11434/api/generate", true).is_ok());
        assert!(verify_endpoint_allowed("http://[::1]:8080/health", true).is_ok());
        assert!(verify_endpoint_allowed("http://127.0.1.1:8080/v1/models", true).is_ok());
    }

    #[test]
    fn blocks_external_when_locked() {
        assert!(verify_endpoint_allowed("https://api.openai.com/v1/chat/completions", true).is_err());
        assert!(verify_endpoint_allowed("https://generativelanguage.googleapis.com/v1", true).is_err());
        assert!(verify_endpoint_allowed("http://localhost.evil.com/steal", true).is_err());
        assert!(verify_endpoint_allowed("http://192.168.1.10:8080/v1", true).is_err());
    }

    #[test]
    fn allows_external_when_unlocked() {
        assert!(verify_endpoint_allowed("https://api.openai.com/v1/chat/completions", false).is_ok());
    }
}
