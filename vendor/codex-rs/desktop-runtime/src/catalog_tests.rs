use super::plugin_to_value;
use super::skill_to_value;
use codex_core_api::AbsolutePathBuf;
use codex_core_plugins::ConfiguredMarketplacePlugin;
use codex_core_plugins::manifest::PluginManifestInterface;
use codex_core_plugins::marketplace::MarketplacePluginAuthPolicy;
use codex_core_plugins::marketplace::MarketplacePluginInstallPolicy;
use codex_core_plugins::marketplace::MarketplacePluginPolicy;
use codex_core_plugins::marketplace::MarketplacePluginSource;
use codex_skills::SkillMetadata;
use std::path::Path;

fn absolute_test_path(path: &str) -> AbsolutePathBuf {
    AbsolutePathBuf::from_absolute_path(
        std::env::current_dir()
            .expect("current directory should exist")
            .join(path),
    )
    .expect("test path should be absolute")
}

#[test]
fn skill_catalog_value_matches_desktop_contract() {
    let skill = SkillMetadata {
        name: "review".to_string(),
        description: "Review changes".to_string(),
        short_description: None,
        model: None,
        interface: None,
        dependencies: None,
        policy: None,
        path_to_skills_md: absolute_test_path("skills/review/SKILL.md"),
        scope: serde_json::from_value(serde_json::json!("user"))
            .expect("skill scope should deserialize"),
        plugin_id: None,
        remote_plugin_id: None,
    };

    let value = skill_to_value(&skill, true);
    assert_eq!(value["name"], "review");
    assert_eq!(value["scope"], "user");
    assert_eq!(value["enabled"], true);
    assert!(value["path"].as_str().is_some());
}

#[test]
fn plugin_catalog_value_flattens_interface_metadata() {
    let plugin = ConfiguredMarketplacePlugin {
        id: "docs@example".to_string(),
        name: "docs".to_string(),
        local_version: Some("1.2.0".to_string()),
        installed_version: Some("1.1.0".to_string()),
        source: MarketplacePluginSource::Local {
            path: absolute_test_path("plugins/docs"),
        },
        policy: MarketplacePluginPolicy {
            installation: MarketplacePluginInstallPolicy::Available,
            authentication: MarketplacePluginAuthPolicy::OnUse,
            products: None,
        },
        interface: Some(PluginManifestInterface {
            display_name: Some("Docs".to_string()),
            short_description: Some("Search project docs".to_string()),
            category: Some("productivity".to_string()),
            ..Default::default()
        }),
        keywords: vec!["docs".to_string()],
        manifest_fallback: None,
        installed: true,
        enabled: true,
    };

    let value = plugin_to_value("example", Path::new("/marketplace.json"), &plugin);
    assert_eq!(value["id"], "docs@example");
    assert_eq!(value["displayName"], "Docs");
    assert_eq!(value["description"], "Search project docs");
    assert_eq!(value["installed"], true);
    assert_eq!(value["authPolicy"], "ON_USE");
    assert_eq!(value["source"]["type"], "local");
}
