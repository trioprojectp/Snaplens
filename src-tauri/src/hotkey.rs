use crate::models::HotkeyCheckResult;

pub fn normalize_hotkey(input: &str) -> String {
    input
        .split('+')
        .map(|part| {
            let p = part.trim();
            match p.to_ascii_lowercase().as_str() {
                "ctrl" | "control" => "Ctrl".to_string(),
                "alt" | "option" => "Alt".to_string(),
                "shift" => "Shift".to_string(),
                "super" | "meta" | "win" | "cmd" | "command" => "Super".to_string(),
                "space" => "Space".to_string(),
                "esc" | "escape" => "Escape".to_string(),
                "prtsc" | "printscreen" => "PrintScreen".to_string(),
                other if other.len() == 1 => other.to_ascii_uppercase(),
                other => {
                    let mut chars = other.chars();
                    match chars.next() {
                        Some(first) => first.to_ascii_uppercase().to_string() + chars.as_str(),
                        None => String::new(),
                    }
                }
            }
        })
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("+")
}

/// Validates a global hotkey string and returns known IDE/CAD/OS conflicts.
pub fn validate_hotkey(input: &str) -> HotkeyCheckResult {
    let normalized = normalize_hotkey(input);
    let parts: Vec<&str> = normalized.split('+').filter(|s| !s.is_empty()).collect();

    if parts.len() < 2 {
        return HotkeyCheckResult {
            valid: false,
            normalized,
            warning: None,
            error: Some("Include at least one modifier (Ctrl, Alt, Shift, or Super) plus a key.".to_string()),
        };
    }

    let has_modifier = parts.iter().any(|p| matches!(*p, "Ctrl" | "Alt" | "Shift" | "Super"));
    let last_is_mod = matches!(parts.last().copied().unwrap_or(""), "Ctrl" | "Alt" | "Shift" | "Super");

    if !has_modifier || last_is_mod {
        return HotkeyCheckResult {
            valid: false,
            normalized,
            warning: None,
            error: Some("Shortcut must end with a non-modifier key (e.g., S, Space, F9).".to_string()),
        };
    }

    let warning = match normalized.as_str() {
        "Ctrl+Alt+S" => Some(
            "Default SnapLens shortcut. Note: JetBrains IDEs (IntelliJ/CLion/PyCharm) use Ctrl+Alt+S for Settings."
                .to_string(),
        ),
        "Super+Shift+S" => Some("Conflicts with Windows Snipping Tool (Win+Shift+S).".to_string()),
        "Ctrl+Shift+S" => Some("Commonly used for 'Save As' in VS Code, KiCad, and Altium.".to_string()),
        _ => None,
    };

    HotkeyCheckResult {
        valid: true,
        normalized,
        warning,
        error: None,
    }
}

/// Converts display format (`Ctrl+Alt+S`) to `tauri-plugin-global-shortcut` format (`ctrl+alt+s`).
pub fn to_plugin_shortcut(input: &str) -> String {
    normalize_hotkey(input).to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_warns_default() {
        let res = validate_hotkey("ctrl + alt + s");
        assert!(res.valid);
        assert_eq!(res.normalized, "Ctrl+Alt+S");
        assert!(res.warning.is_some());
    }

    #[test]
    fn rejects_invalid_shortcuts() {
        assert!(!validate_hotkey("S").valid);
        assert!(!validate_hotkey("Ctrl+Alt").valid);
    }

    #[test]
    fn converts_to_plugin_format() {
        assert_eq!(to_plugin_shortcut("Ctrl+Alt+S"), "ctrl+alt+s");
        assert_eq!(to_plugin_shortcut("Ctrl+Shift+Space"), "ctrl+shift+space");
    }
}
