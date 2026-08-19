use codex_core_plugins::ConfiguredMarketplaceListOutcome;
use codex_core_plugins::ConfiguredMarketplacePlugin;
use codex_core_plugins::marketplace::MarketplacePluginAuthPolicy;
use codex_core_plugins::marketplace::MarketplacePluginInstallPolicy;
use codex_core_plugins::marketplace::MarketplacePluginSource;
use codex_skills::SkillMetadata;
use codex_skills_extension::SkillLoadOutcome;
use serde_json::Value;
use serde_json::json;
use std::path::Path;

pub(crate) fn skills_response(cwd: &Path, outcome: &SkillLoadOutcome) -> Value {
    let data = outcome
        .skills
        .iter()
        .map(|skill| skill_to_value(skill, outcome.is_skill_enabled(skill)))
        .collect::<Vec<_>>();
    let errors = outcome
        .errors
        .iter()
        .map(|error| {
            json!({
                "path": error.path,
                "message": error.message,
            })
        })
        .collect::<Vec<_>>();

    json!({
        "cwd": cwd,
        "data": data,
        "errors": errors,
    })
}

fn skill_to_value(skill: &SkillMetadata, enabled: bool) -> Value {
    let interface = skill.interface.as_ref().map(|interface| {
        json!({
            "displayName": interface.display_name,
            "shortDescription": interface.short_description,
            "iconSmall": interface.icon_small,
            "iconLarge": interface.icon_large,
            "brandColor": interface.brand_color,
            "defaultPrompt": interface.default_prompt,
        })
    });
    let dependencies = skill.dependencies.as_ref().map(|dependencies| {
        let tools = dependencies
            .tools
            .iter()
            .map(|tool| {
                json!({
                    "type": tool.r#type,
                    "value": tool.value,
                    "description": tool.description,
                    "transport": tool.transport,
                    "command": tool.command,
                    "url": tool.url,
                })
            })
            .collect::<Vec<_>>();
        json!({ "tools": tools })
    });

    json!({
        "name": skill.name,
        "description": skill.description,
        "shortDescription": skill.short_description,
        "interface": interface,
        "dependencies": dependencies,
        "path": skill.path_to_skills_md,
        "scope": skill.scope,
        "enabled": enabled,
        "pluginId": skill.plugin_id,
        "remotePluginId": skill.remote_plugin_id,
    })
}

pub(crate) fn plugins_response(outcome: ConfiguredMarketplaceListOutcome) -> Value {
    let data = outcome
        .marketplaces
        .iter()
        .flat_map(|marketplace| {
            marketplace.plugins.iter().map(|plugin| {
                plugin_to_value(&marketplace.name, marketplace.path.as_path(), plugin)
            })
        })
        .collect::<Vec<_>>();
    let marketplaces = outcome
        .marketplaces
        .iter()
        .map(|marketplace| {
            let plugins = marketplace
                .plugins
                .iter()
                .map(|plugin| {
                    plugin_to_value(&marketplace.name, marketplace.path.as_path(), plugin)
                })
                .collect::<Vec<_>>();
            json!({
                "name": marketplace.name,
                "displayName": marketplace
                    .interface
                    .as_ref()
                    .and_then(|interface| interface.display_name.as_ref()),
                "path": marketplace.path,
                "plugins": plugins,
            })
        })
        .collect::<Vec<_>>();
    let errors = outcome
        .errors
        .iter()
        .map(|error| {
            json!({
                "path": error.path,
                "message": error.message,
            })
        })
        .collect::<Vec<_>>();

    json!({
        "data": data,
        "marketplaces": marketplaces,
        "errors": errors,
    })
}

fn plugin_to_value(
    marketplace_name: &str,
    marketplace_path: &Path,
    plugin: &ConfiguredMarketplacePlugin,
) -> Value {
    let interface = plugin.interface.as_ref();
    let display_name = interface
        .and_then(|interface| interface.display_name.as_deref())
        .unwrap_or(&plugin.name);
    let description = interface.and_then(|interface| {
        interface
            .short_description
            .as_ref()
            .or(interface.long_description.as_ref())
    });
    let icon = interface.and_then(|interface| {
        interface
            .logo_dark
            .as_ref()
            .or(interface.logo.as_ref())
            .or(interface.composer_icon.as_ref())
    });
    let install_policy = match plugin.policy.installation {
        MarketplacePluginInstallPolicy::NotAvailable => "NOT_AVAILABLE",
        MarketplacePluginInstallPolicy::Available => "AVAILABLE",
        MarketplacePluginInstallPolicy::InstalledByDefault => "INSTALLED_BY_DEFAULT",
    };
    let auth_policy = match plugin.policy.authentication {
        MarketplacePluginAuthPolicy::OnInstall => "ON_INSTALL",
        MarketplacePluginAuthPolicy::OnUse => "ON_USE",
    };

    json!({
        "id": plugin.id,
        "name": plugin.name,
        "displayName": display_name,
        "description": description,
        "enabled": plugin.enabled,
        "installed": plugin.installed,
        "localVersion": plugin.local_version,
        "installedVersion": plugin.installed_version,
        "icon": icon,
        "category": interface.and_then(|interface| interface.category.as_ref()),
        "brandColor": interface.and_then(|interface| interface.brand_color.as_ref()),
        "keywords": plugin.keywords,
        "marketplace": marketplace_name,
        "marketplacePath": marketplace_path,
        "source": plugin_source_to_value(&plugin.source),
        "installPolicy": install_policy,
        "authPolicy": auth_policy,
    })
}

fn plugin_source_to_value(source: &MarketplacePluginSource) -> Value {
    match source {
        MarketplacePluginSource::Local { path } => json!({
            "type": "local",
            "path": path,
        }),
        MarketplacePluginSource::Git {
            url,
            path,
            ref_name,
            sha,
        } => json!({
            "type": "git",
            "url": url,
            "path": path,
            "ref": ref_name,
            "sha": sha,
        }),
        MarketplacePluginSource::Npm {
            package,
            version,
            registry,
        } => json!({
            "type": "npm",
            "package": package,
            "version": version,
            "registry": registry,
        }),
    }
}

#[cfg(test)]
#[path = "catalog_tests.rs"]
mod tests;
