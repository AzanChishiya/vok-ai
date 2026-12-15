#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_bad_input() {
        assert!(validate_user_input("  hi  ").is_ok());
        assert!(validate_user_input("   ").is_err());
        assert!(validate_user_input(&"a".repeat(MAX_INPUT_BYTES + 1)).is_err());
        assert!(validate_user_input("a\0b").is_err());
    }

    #[test]
    fn redacts_common_secrets() {
        let fake1 = concat!("sk-", "abc123def456");
        let fake2 = concat!("ghp_", "aaaaaaaaaaaaaaaaaaaa");
        let pw = concat!("password", "=", "hunter2");
        let s = redact_secrets(&format!("key {fake1} and {fake2} and {pw}"));
        assert!(!s.contains(fake1));
        assert!(!s.contains(fake2));
        assert!(!s.contains("hunter2"));
        assert!(s.contains("and"));
    }

    #[test]
    fn approval_policy() {
        assert!(requires_approval("git_push"));
        assert!(requires_approval("shell_exec"));
        assert!(!requires_approval("analyze_code"));
        assert!(!requires_approval("memory_search"));
    }
}
