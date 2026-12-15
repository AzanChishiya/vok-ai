#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedUrl {
    pub scheme: String,
    pub host: String,
    pub port: u16,
    pub path: String,
}

/// Parse and validate an absolute http(s) URL. Blocks credentials in URL, localhost and private IPs.
pub fn validate_url(url: &str) -> Result<ParsedUrl> {
    let url = url.trim();
    if url.len() > 2048 {
        return Err(VokError::Limit("url is too long".into()));
    }
    let (scheme, rest) = url.split_once("://").ok_or_else(|| VokError::InvalidInput("url needs http:// or https://".into()))?;
    let scheme = scheme.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err(VokError::InvalidInput("only http and https URLs are allowed".into()));
    }
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, "/"),
    };
    if authority.is_empty() || authority.contains('@') {
        return Err(VokError::InvalidInput("url credentials are not allowed".into()));
    }
    let (host, port) = match authority.rsplit_once(':') {
        Some((h, p)) if !h.contains(']') || h.ends_with(']') => {
            let port: u16 = p.parse().map_err(|_| VokError::InvalidInput("invalid port".into()))?;
            (h.to_string(), port)
        }
        _ => (authority.to_string(), if scheme == "https" { 443 } else { 80 }),
    };
    let host_l = host.to_ascii_lowercase().trim_matches(['[', ']']).to_string();
    if host_l.is_empty() || host_l == "localhost" || host_l.ends_with(".localhost") || host_l.ends_with(".local") || host_l.ends_with(".internal") {
        return Err(VokError::PermissionDenied("local network URLs are blocked".into()));
    }
    if let Ok(ip) = host_l.parse::<IpAddr>() {
        if is_blocked_ip(ip) {
            return Err(VokError::PermissionDenied("private or reserved IP addresses are blocked".into()));
        }
    }
    Ok(ParsedUrl { scheme, host: host_l, port, path: path.to_string() })
}

fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_broadcast() || v4.is_unspecified()
                || v4.octets()[0] == 100 && (v4.octets()[1] & 0xc0) == 64 // CGNAT
                || v4.octets()[0] >= 224 // multicast/reserved
        }
        IpAddr::V6(v6) => {
            v6.is_loopback() || v6.is_unspecified() || v6.is_unique_local() || v6.is_unicast_link_local()
                || v6.to_ipv4_mapped().map(|v4| is_blocked_ip(IpAddr::V4(v4))).unwrap_or(false)
        }
    }
}

/// Join a relative path to a sandbox root. Rejects absolute paths, `..`, and symlink escapes.
pub fn safe_join(root: &Path, rel: &str) -> Result<PathBuf> {
    let rel = rel.trim();
    if rel.is_empty() || rel.contains('\0') {
        return Err(VokError::InvalidInput("empty path".into()));
    }
    let p = Path::new(rel);
    if p.is_absolute() {
        return Err(VokError::PermissionDenied("absolute paths are not allowed".into()));
    }
    let mut joined = root.to_path_buf();
    for comp in p.components() {
        match comp {
            Component::Normal(part) => joined.push(part),
            Component::CurDir => {}
            _ => return Err(VokError::PermissionDenied("path traversal is not allowed".into())),
        }
    }
    let canon_root = root.canonicalize().map_err(|e| VokError::InvalidInput(format!("sandbox root: {e}")))?;
    let canon = joined.canonicalize().map_err(|e| VokError::NotFound(format!("{rel}: {e}")))?;
    if !canon.starts_with(&canon_root) {
        return Err(VokError::PermissionDenied("path escapes the sandbox".into()));
    }
    Ok(canon)
}

/// Tools that must always require explicit human approval.
pub const APPROVAL_REQUIRED: &[&str] = &[
    "git_push", "git_create_pr", "publish", "deploy", "delete_data", "shell_exec", "send_email", "purchase",
];

pub fn requires_approval(tool: &str) -> bool {
    let t = tool.to_ascii_lowercase();
    APPROVAL_REQUIRED.iter().any(|r| t == *r || t.contains(r)) || t.starts_with("git_write")
}
