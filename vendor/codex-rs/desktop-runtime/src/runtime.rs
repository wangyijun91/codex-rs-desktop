use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::Context;
use anyhow::bail;
use codex_core_api::AbsolutePathBuf;
use codex_core_api::Arg0DispatchPaths;
use codex_core_api::AskForApproval;
use codex_core_api::AuthManager;
use codex_core_api::CodexAppsToolsCache;
use codex_core_api::CodexHomeUserInstructionsProvider;
use codex_core_api::CodexThread;
use codex_core_api::Config;
use codex_core_api::ConfigBuilder;
use codex_core_api::Constrained;
use codex_core_api::EnvironmentManager;
use codex_core_api::ExecServerRuntimePaths;
use codex_core_api::ExtensionRegistryBuilder;
use codex_core_api::INTERACTIVE_SESSION_SOURCES;
use codex_core_api::NewThread;
use codex_core_api::Op;
use codex_core_api::PermissionProfile;
use codex_core_api::Permissions;
use codex_core_api::RefreshStrategy;
use codex_core_api::ReviewDecision;
use codex_core_api::SessionConfiguredEvent;
use codex_core_api::SessionSource;
use codex_core_api::StartIfIdleSubmission;
use codex_core_api::StartThreadOptions;
use codex_core_api::StateDbHandle;
use codex_core_api::ThreadId;
use codex_core_api::ThreadManager;
use codex_core_api::TurnInputRequest;
use codex_core_api::UserInput;
use codex_core_api::build_models_manager;
use codex_core_api::find_thread_path_by_id_str;
use codex_core_api::init_state_db;
use codex_core_api::install_image_generation_extension;
use codex_core_api::local_agent_graph_store_from_state_db;
use codex_core_api::resolve_installation_id;
use codex_core_api::set_default_originator;
use codex_core_api::thread_store_from_config;
use codex_skills_extension::HostSkillsLoadInput;
use codex_thread_store::ArchiveThreadsParams;
use codex_thread_store::DeleteThreadsParams;
use codex_thread_store::ListThreadsParams;
use codex_thread_store::ReadThreadParams;
use codex_thread_store::SortDirection as StoreSortDirection;
use codex_thread_store::ThreadMetadataPatch;
use codex_thread_store::ThreadSortKey as StoreThreadSortKey;
use codex_thread_store::ThreadStore;
use serde::de::DeserializeOwned;
use serde_json::Value;
use serde_json::json;
use tokio::io::AsyncBufReadExt;
use tokio::io::AsyncWriteExt;
use tokio::io::BufReader;
use tokio::sync::Mutex;
use tokio::sync::RwLock;
use tokio::sync::mpsc;

use crate::protocol::ApprovalKind;
use crate::protocol::ApprovalPayload;
use crate::protocol::ListPluginsPayload;
use crate::protocol::ListSkillsPayload;
use crate::protocol::RenameThreadPayload;
use crate::protocol::ResumeThreadPayload;
use crate::protocol::RuntimeMessage;
use crate::protocol::RuntimeRequest;
use crate::protocol::StartThreadPayload;
use crate::protocol::StartTurnPayload;
use crate::protocol::ThreadIdPayload;
use crate::thread_events;

struct LoadedThread {
    thread: Arc<CodexThread>,
    configured: SessionConfiguredEvent,
}

struct DesktopRuntime {
    base_config: Config,
    state_db: Option<StateDbHandle>,
    auth_manager: Arc<AuthManager>,
    thread_manager: Arc<ThreadManager>,
    thread_store: Arc<dyn ThreadStore>,
    thread_lifecycle: Mutex<()>,
    threads: RwLock<HashMap<String, LoadedThread>>,
    output: mpsc::UnboundedSender<RuntimeMessage>,
}

pub(crate) async fn run(arg0_paths: Arg0DispatchPaths) -> anyhow::Result<()> {
    if let Err(error) = set_default_originator("codex_desktop".to_string()) {
        tracing::warn!(?error, "failed to set desktop runtime originator");
    }

    let (output_tx, output_rx) = mpsc::unbounded_channel();
    let writer = tokio::spawn(write_messages(output_rx));
    let runtime = Arc::new(DesktopRuntime::new(arg0_paths, output_tx.clone()).await?);
    let mut lines = BufReader::new(tokio::io::stdin()).lines();

    while let Some(line) = lines.next_line().await.context("read runtime request")? {
        if line.trim().is_empty() {
            continue;
        }
        let request = match serde_json::from_str::<RuntimeRequest>(&line) {
            Ok(request) => request,
            Err(error) => {
                let _ = output_tx.send(RuntimeMessage::failure(0, "invalid_request", error));
                continue;
            }
        };
        let runtime = Arc::clone(&runtime);
        let output = output_tx.clone();
        tokio::spawn(async move {
            let id = request.id;
            let message = match runtime.handle(request).await {
                Ok(result) => RuntimeMessage::success(id, result),
                Err(error) => RuntimeMessage::failure(id, "runtime_error", error),
            };
            let _ = output.send(message);
        });
    }

    runtime.shutdown().await;
    drop(runtime);
    drop(output_tx);
    writer.await.context("join runtime output writer")??;
    Ok(())
}

impl DesktopRuntime {
    async fn new(
        arg0_paths: Arg0DispatchPaths,
        output: mpsc::UnboundedSender<RuntimeMessage>,
    ) -> anyhow::Result<Self> {
        let mut config = ConfigBuilder::default()
            .build()
            .await
            .context("load Codex config")?;
        config.codex_self_exe = arg0_paths.codex_self_exe;
        config.codex_linux_sandbox_exe = arg0_paths.codex_linux_sandbox_exe;
        config.main_execve_wrapper_exe = arg0_paths.main_execve_wrapper_exe;
        config.ephemeral = false;

        let state_db = init_state_db(&config).await;
        let auth_manager =
            AuthManager::shared_from_config(&config, /*enable_codex_api_key_env*/ true)
                .await
                .context("initialize Codex authentication")?;
        let local_runtime_paths = ExecServerRuntimePaths::from_optional_paths(
            config.codex_self_exe.clone(),
            config.codex_linux_sandbox_exe.clone(),
        )?;
        let environment_manager = Arc::new(
            EnvironmentManager::from_codex_home(
                config.codex_home.clone(),
                Some(local_runtime_paths),
                config.http_client_factory(),
            )
            .await?,
        );
        let thread_store = thread_store_from_config(&config, state_db.clone());
        let runtime_thread_store = Arc::clone(&thread_store);
        let installation_id = resolve_installation_id(&config.codex_home).await?;
        let user_instructions_provider = Arc::new(CodexHomeUserInstructionsProvider::new(
            config.codex_home.clone(),
        ));
        let mut extensions = ExtensionRegistryBuilder::<Config>::new();
        install_image_generation_extension(
            &mut extensions,
            Arc::clone(&auth_manager),
            |thread_config: &Config| Some(thread_config.codex_home.clone()),
        );
        let thread_manager = Arc::new(ThreadManager::new(
            &config,
            Arc::clone(&auth_manager),
            build_models_manager(&config, Arc::clone(&auth_manager)),
            CodexAppsToolsCache::default(),
            SessionSource::Custom("codex_desktop".to_string()),
            environment_manager,
            Arc::new(extensions.build()),
            user_instructions_provider,
            /*analytics_events_client*/ None,
            thread_store,
            local_agent_graph_store_from_state_db(state_db.as_ref()),
            installation_id,
            /*attestation_provider*/ None,
            /*external_time_provider*/ None,
        ));

        Ok(Self {
            base_config: config,
            state_db,
            auth_manager,
            thread_manager,
            thread_store: runtime_thread_store,
            thread_lifecycle: Mutex::new(()),
            threads: RwLock::new(HashMap::new()),
            output,
        })
    }

    async fn handle(&self, request: RuntimeRequest) -> anyhow::Result<Value> {
        match request.command.as_str() {
            "runtime.initialize" => Ok(json!({
                "version": env!("CARGO_PKG_VERSION"),
                "codexHome": self.base_config.codex_home,
                "platform": std::env::consts::OS,
                "architecture": std::env::consts::ARCH,
            })),
            "threads.list" => self.list_threads().await,
            "models.list" => self.list_models().await,
            "account.read" => self.read_account().await,
            "thread.start" => self.start_thread(payload(request.payload)?).await,
            "thread.resume" => self.resume_thread(payload(request.payload)?).await,
            "thread.rename" => self.rename_thread(payload(request.payload)?).await,
            "thread.archive" => self.archive_thread(payload(request.payload)?).await,
            "thread.delete" => self.delete_thread(payload(request.payload)?).await,
            "turn.start" => self.start_turn(payload(request.payload)?).await,
            "turn.interrupt" => self.interrupt_turn(payload(request.payload)?).await,
            "approval.resolve" => self.resolve_approval(payload(request.payload)?).await,
            "skills.list" => self.list_skills(payload_or_default(request.payload)?).await,
            "plugins.list" => {
                self.list_plugins(payload_or_default(request.payload)?)
                    .await
            }
            command => bail!("unknown desktop runtime command: {command}"),
        }
    }

    async fn list_threads(&self) -> anyhow::Result<Value> {
        let _lifecycle_guard = self.thread_lifecycle.lock().await;
        let mut allowed_sources = INTERACTIVE_SESSION_SOURCES.clone();
        allowed_sources.push(SessionSource::Custom("codex_desktop".to_string()));
        let page = self
            .thread_store
            .list_threads(ListThreadsParams {
                page_size: 100,
                cursor: None,
                sort_key: StoreThreadSortKey::UpdatedAt,
                sort_direction: StoreSortDirection::Desc,
                allowed_sources,
                model_providers: Some(vec![self.base_config.model_provider_id.clone()]),
                cwd_filters: None,
                section: None,
                project_id: None,
                archived: false,
                search_term: None,
                relation_filter: None,
                use_state_db_only: false,
            })
            .await?;
        let data = page
            .items
            .into_iter()
            .map(|item| {
                json!({
                    "id": item.thread_id.to_string(),
                    "preview": if item.preview.is_empty() { item.first_user_message.unwrap_or_default() } else { item.preview },
                    "name": item.name,
                    "cwd": item.cwd.to_string_lossy(),
                    "createdAt": item.created_at,
                    "updatedAt": item.updated_at,
                    "status": "notLoaded",
                    "rolloutPath": item.rollout_path,
                })
            })
            .collect::<Vec<_>>();
        Ok(json!({ "data": data }))
    }

    async fn list_models(&self) -> anyhow::Result<Value> {
        let models = self
            .thread_manager
            .list_models(
                RefreshStrategy::OnlineIfUncached,
                self.base_config.http_client_factory(),
            )
            .await;
        let data = models
            .into_iter()
            .filter(|model| model.show_in_picker)
            .map(|model| {
                let efforts = model
                    .supported_reasoning_efforts
                    .into_iter()
                    .map(|preset| {
                        json!({
                            "reasoningEffort": preset.effort.to_string(),
                            "description": preset.description,
                        })
                    })
                    .collect::<Vec<_>>();
                json!({
                    "id": model.id,
                    "model": model.model,
                    "displayName": model.display_name,
                    "description": model.description,
                    "isDefault": model.is_default,
                    "defaultReasoningEffort": model.default_reasoning_effort.to_string(),
                    "supportedReasoningEfforts": efforts,
                })
            })
            .collect::<Vec<_>>();
        Ok(json!({ "data": data }))
    }

    async fn read_account(&self) -> anyhow::Result<Value> {
        let Some(auth) = self.auth_manager.auth().await else {
            return Ok(json!({ "account": Value::Null }));
        };
        Ok(json!({
            "account": {
                "email": auth.get_account_email(),
                "planType": auth.account_plan_type().map(|plan| format!("{plan:?}")),
                "authMode": self.auth_manager.auth_mode().map(|mode| format!("{mode:?}")),
            }
        }))
    }

    async fn list_skills(&self, request: ListSkillsPayload) -> anyhow::Result<Value> {
        let config = self.catalog_config(request.cwd.as_deref()).await?;
        let skills_service = self.thread_manager.skills_service();
        let plugins_manager = self.thread_manager.plugins_manager();
        if request.force_reload {
            plugins_manager.clear_cache();
            skills_service.clear_cache();
        }

        let plugins_input = config.plugins_config_input();
        let plugins = plugins_manager.plugins_for_config(&plugins_input).await;
        let skills_input = HostSkillsLoadInput::new(
            config.cwd.clone(),
            plugins.effective_plugin_skill_roots(),
            config.config_layer_stack.clone(),
        )
        .with_plugin_skill_snapshots(
            plugins_manager.plugin_skill_snapshots_for_config(&plugins_input),
        );
        let filesystem = self
            .thread_manager
            .environment_manager()
            .default_environment()
            .map(|environment| environment.get_filesystem());
        let snapshot = skills_service
            .snapshot_for_config(&skills_input, filesystem)
            .await;
        Ok(crate::catalog::skills_response(
            config.cwd.as_path(),
            snapshot.outcome(),
        ))
    }

    async fn list_plugins(&self, request: ListPluginsPayload) -> anyhow::Result<Value> {
        let config = self.catalog_config(request.cwd.as_deref()).await?;
        let plugins_manager = self.thread_manager.plugins_manager();
        let plugins_input = config.plugins_config_input();
        let roots = request
            .cwd
            .is_some()
            .then(|| vec![config.cwd.clone()])
            .unwrap_or_default();
        if request.force_reload {
            plugins_manager
                .refresh_non_curated_plugin_cache_for_config(&plugins_input, &roots)
                .await;
            plugins_manager.clear_cache();
        }

        let outcome = tokio::task::spawn_blocking(move || {
            plugins_manager.list_marketplaces_for_config(
                &plugins_input,
                &roots,
                /*include_openai_curated*/ true,
            )
        })
        .await
        .context("join plugin marketplace listing")??;
        Ok(crate::catalog::plugins_response(outcome))
    }

    async fn catalog_config(&self, cwd: Option<&str>) -> anyhow::Result<Config> {
        let Some(cwd) = cwd else {
            return Ok(self.base_config.clone());
        };
        ConfigBuilder::default()
            .codex_home(self.base_config.codex_home.to_path_buf())
            .fallback_cwd(Some(PathBuf::from(cwd)))
            .build()
            .await
            .context("load Codex catalog config")
    }

    async fn start_thread(&self, request: StartThreadPayload) -> anyhow::Result<Value> {
        let config = self.thread_config(
            &request.cwd,
            request.model,
            request.reasoning_effort,
            request.approval_policy,
        )?;
        let NewThread {
            thread_id,
            thread,
            session_configured,
        } = self
            .thread_manager
            .start_thread(StartThreadOptions::new(config))
            .await?;
        let thread_id = thread_id.to_string();
        self.install_thread(
            thread_id.clone(),
            Arc::clone(&thread),
            session_configured.clone(),
        )
        .await;
        Ok(thread_result(&session_configured))
    }

    async fn resume_thread(&self, request: ResumeThreadPayload) -> anyhow::Result<Value> {
        let _lifecycle_guard = self.thread_lifecycle.lock().await;
        if let Some(loaded) = self.threads.read().await.get(&request.thread_id) {
            return Ok(thread_result(&loaded.configured));
        }
        let rollout_path = find_thread_path_by_id_str(
            self.base_config.codex_home.as_path(),
            &request.thread_id,
            self.state_db.as_deref(),
        )
        .await?
        .with_context(|| format!("thread {} was not found", request.thread_id))?;
        let cwd = request.cwd.unwrap_or_else(|| {
            self.base_config
                .cwd
                .to_path_buf()
                .to_string_lossy()
                .into_owned()
        });
        let config = self.thread_config(&cwd, None, None, None)?;
        let NewThread {
            thread_id,
            thread,
            session_configured,
        } = self
            .thread_manager
            .resume_thread_from_rollout(
                config,
                rollout_path,
                Arc::clone(&self.auth_manager),
                /*parent_trace*/ None,
                Default::default(),
            )
            .await?;
        let thread_id = thread_id.to_string();
        self.install_thread(thread_id, Arc::clone(&thread), session_configured.clone())
            .await;
        Ok(thread_result(&session_configured))
    }

    async fn rename_thread(&self, request: RenameThreadPayload) -> anyhow::Result<Value> {
        let _lifecycle_guard = self.thread_lifecycle.lock().await;
        let thread_id = parse_thread_id(&request.thread_id)?;
        let name = normalize_thread_name(&request.name)?;
        self.thread_manager
            .update_thread_metadata(
                thread_id,
                ThreadMetadataPatch {
                    name: Some(Some(name.clone())),
                    ..Default::default()
                },
                /*include_archived*/ false,
            )
            .await?;
        if let Some(loaded) = self.threads.write().await.get_mut(&request.thread_id) {
            loaded.configured.thread_name = Some(name.clone());
        }
        Ok(json!({ "threadId": request.thread_id, "name": name }))
    }

    async fn archive_thread(&self, request: ThreadIdPayload) -> anyhow::Result<Value> {
        let _lifecycle_guard = self.thread_lifecycle.lock().await;
        let thread_id = parse_thread_id(&request.thread_id)?;
        let subtree_thread_ids = self
            .thread_manager
            .list_agent_subtree_thread_ids(thread_id)
            .await?;
        let mut archive_thread_ids = Vec::new();
        for (index, candidate_id) in subtree_thread_ids.iter().copied().enumerate() {
            match self
                .thread_store
                .read_thread(ReadThreadParams {
                    thread_id: candidate_id,
                    include_archived: index > 0,
                    include_history: false,
                })
                .await
            {
                Ok(thread) if thread.archived_at.is_none() => archive_thread_ids.push(candidate_id),
                Ok(_) => {}
                Err(error) if index > 0 => {
                    tracing::warn!(
                        %candidate_id,
                        %error,
                        "failed to read descendant while archiving desktop thread"
                    );
                }
                Err(error) => return Err(error.into()),
            }
        }
        if archive_thread_ids.is_empty() {
            return Ok(json!({ "threadId": request.thread_id, "archivedThreadIds": [] }));
        }

        archive_thread_ids[1..].reverse();
        for candidate_id in archive_thread_ids.iter().copied() {
            self.prepare_thread_for_removal(candidate_id, "archive")
                .await;
        }
        let archived_thread_ids = self
            .thread_store
            .archive_threads(ArchiveThreadsParams {
                thread_ids: archive_thread_ids,
                writer_lock_thread_ids: subtree_thread_ids,
            })
            .await?
            .into_iter()
            .map(|id| id.to_string())
            .collect::<Vec<_>>();
        Ok(json!({
            "threadId": request.thread_id,
            "archivedThreadIds": archived_thread_ids,
        }))
    }

    async fn delete_thread(&self, request: ThreadIdPayload) -> anyhow::Result<Value> {
        let _lifecycle_guard = self.thread_lifecycle.lock().await;
        let thread_id = parse_thread_id(&request.thread_id)?;
        let subtree_thread_ids = self
            .thread_manager
            .list_agent_subtree_thread_ids(thread_id)
            .await?;
        for candidate_id in subtree_thread_ids.iter().copied() {
            self.prepare_thread_for_removal(candidate_id, "delete")
                .await;
        }

        let mut delete_order = subtree_thread_ids
            .iter()
            .skip(1)
            .rev()
            .copied()
            .collect::<Vec<_>>();
        delete_order.push(thread_id);
        self.thread_store
            .delete_threads(DeleteThreadsParams {
                thread_ids: delete_order.clone(),
            })
            .await?;
        if let Some(state_db) = self.state_db.as_ref() {
            state_db
                .delete_threads_strict(subtree_thread_ids.as_slice())
                .await?;
        }
        Ok(json!({
            "threadId": request.thread_id,
            "deletedThreadIds": delete_order.into_iter().map(|id| id.to_string()).collect::<Vec<_>>(),
        }))
    }

    async fn prepare_thread_for_removal(&self, thread_id: ThreadId, operation: &str) {
        let desktop_thread = self
            .threads
            .write()
            .await
            .remove(&thread_id.to_string())
            .map(|loaded| loaded.thread);
        let managed_thread = self.thread_manager.remove_thread(&thread_id).await;
        if let Some(thread) = managed_thread.or(desktop_thread) {
            match tokio::time::timeout(Duration::from_secs(10), thread.shutdown_and_wait()).await {
                Ok(Ok(())) => {}
                Ok(Err(error)) => {
                    tracing::warn!(%thread_id, %error, %operation, "failed to shut down desktop thread");
                }
                Err(_) => {
                    tracing::warn!(%thread_id, %operation, "desktop thread shutdown timed out");
                }
            }
        }
    }

    async fn start_turn(&self, request: StartTurnPayload) -> anyhow::Result<Value> {
        let thread = self.thread(&request.thread_id).await?;
        let inputs = user_inputs_for_turn(request.text, request.local_image_paths)?;
        let submission = thread
            .start_turn_if_idle(TurnInputRequest::user_input(inputs))
            .await?;
        match submission {
            StartIfIdleSubmission::Started { turn_id } => Ok(json!({ "turnId": turn_id })),
            StartIfIdleSubmission::NotSubmitted { reason } => {
                bail!("turn was not submitted: {reason:?}")
            }
        }
    }

    async fn interrupt_turn(&self, request: ThreadIdPayload) -> anyhow::Result<Value> {
        self.thread(&request.thread_id)
            .await?
            .submit(Op::Interrupt)
            .await?;
        Ok(json!({}))
    }

    async fn resolve_approval(&self, request: ApprovalPayload) -> anyhow::Result<Value> {
        let decision: ReviewDecision = serde_json::from_value(request.decision)?;
        let op = match request.kind {
            ApprovalKind::Command => Op::ExecApproval {
                id: request.approval_id,
                turn_id: request.turn_id,
                decision,
            },
            ApprovalKind::Patch => Op::PatchApproval {
                id: request.approval_id,
                decision,
            },
        };
        self.thread(&request.thread_id).await?.submit(op).await?;
        Ok(json!({}))
    }

    fn thread_config(
        &self,
        cwd: &str,
        model: Option<String>,
        reasoning_effort: Option<String>,
        approval_policy: Option<String>,
    ) -> anyhow::Result<Config> {
        let cwd = AbsolutePathBuf::from_absolute_path(PathBuf::from(cwd))?;
        let mut config = self.base_config.clone();
        config.cwd = cwd.clone();
        config.workspace_roots = vec![cwd];
        if model.is_some() {
            config.model = model;
        }
        if let Some(effort) = reasoning_effort {
            config.model_reasoning_effort = Some(serde_json::from_value(json!(effort))?);
        }
        let approval_policy = approval_policy
            .map(|policy| serde_json::from_value(json!(policy)))
            .transpose()?
            .unwrap_or(AskForApproval::OnRequest);
        config.permissions = Permissions::from_approval_and_profile(
            Constrained::allow_any(approval_policy),
            Constrained::allow_any(PermissionProfile::workspace_write()),
        )?;
        config.ephemeral = false;
        Ok(config)
    }

    async fn install_thread(
        &self,
        thread_id: String,
        thread: Arc<CodexThread>,
        configured: SessionConfiguredEvent,
    ) {
        self.threads.write().await.insert(
            thread_id.clone(),
            LoadedThread {
                thread: Arc::clone(&thread),
                configured,
            },
        );
        thread_events::spawn(thread_id, thread, self.output.clone());
    }

    async fn thread(&self, thread_id: &str) -> anyhow::Result<Arc<CodexThread>> {
        self.threads
            .read()
            .await
            .get(thread_id)
            .map(|loaded| Arc::clone(&loaded.thread))
            .with_context(|| format!("thread {thread_id} is not loaded"))
    }

    async fn shutdown(&self) {
        let threads = self
            .threads
            .write()
            .await
            .drain()
            .map(|(_, loaded)| loaded.thread)
            .collect::<Vec<_>>();
        for thread in threads {
            let _ = thread.shutdown_and_wait().await;
        }
    }
}

fn parse_thread_id(value: &str) -> anyhow::Result<ThreadId> {
    ThreadId::from_string(value).with_context(|| format!("invalid thread id: {value}"))
}

fn normalize_thread_name(value: &str) -> anyhow::Result<String> {
    let name = value.trim();
    if name.is_empty() {
        bail!("thread name must not be empty");
    }
    Ok(name.to_string())
}

fn user_inputs_for_turn(
    text: String,
    local_image_paths: Vec<PathBuf>,
) -> anyhow::Result<Vec<UserInput>> {
    if local_image_paths.is_empty() && text.trim().is_empty() {
        bail!("turn input must include text or an image");
    }

    let mut inputs = Vec::with_capacity(local_image_paths.len() + usize::from(!text.is_empty()));
    for path in local_image_paths {
        if !is_supported_image_path(&path) {
            bail!("unsupported image format: {}", path.display());
        }
        inputs.push(UserInput::LocalImage { path, detail: None });
    }
    if !text.is_empty() {
        inputs.push(UserInput::Text {
            text,
            text_elements: Vec::new(),
        });
    }
    Ok(inputs)
}

fn is_supported_image_path(path: &std::path::Path) -> bool {
    matches!(
        path.extension()
            .and_then(|extension| extension.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "gif" | "webp")
    )
}

#[cfg(test)]
mod input_tests {
    use super::is_supported_image_path;
    use super::normalize_thread_name;
    use super::parse_thread_id;
    use super::user_inputs_for_turn;
    use codex_core_api::UserInput;
    use std::path::Path;
    use std::path::PathBuf;

    #[test]
    fn builds_images_before_text() {
        let inputs = user_inputs_for_turn(
            "describe this".to_string(),
            vec![
                PathBuf::from("/tmp/photo.JPG"),
                PathBuf::from("/tmp/diagram.webp"),
            ],
        )
        .expect("supported images should build");

        assert!(matches!(inputs[0], UserInput::LocalImage { .. }));
        assert!(matches!(inputs[1], UserInput::LocalImage { .. }));
        assert!(matches!(inputs[2], UserInput::Text { ref text, .. } if text == "describe this"));
    }

    #[test]
    fn supports_image_only_turns() {
        let inputs = user_inputs_for_turn(String::new(), vec![PathBuf::from("/tmp/photo.png")])
            .expect("image-only turns should build");
        assert_eq!(inputs.len(), 1);
        assert!(matches!(inputs[0], UserInput::LocalImage { .. }));
    }

    #[test]
    fn rejects_empty_and_unsupported_inputs() {
        assert!(user_inputs_for_turn(String::new(), Vec::new()).is_err());
        assert!(!is_supported_image_path(Path::new("/tmp/photo.svg")));
        assert!(
            user_inputs_for_turn("look".to_string(), vec![PathBuf::from("/tmp/photo.svg")],)
                .is_err()
        );
    }

    #[test]
    fn validates_lifecycle_input() {
        assert_eq!(
            normalize_thread_name("  Release notes  ").unwrap(),
            "Release notes"
        );
        assert!(normalize_thread_name("   ").is_err());
        assert!(parse_thread_id("11111111-1111-4111-8111-111111111111").is_ok());
        assert!(parse_thread_id("not-a-thread").is_err());
    }
}

fn payload<T: DeserializeOwned>(value: Value) -> anyhow::Result<T> {
    serde_json::from_value(value).context("decode runtime command payload")
}

fn payload_or_default<T: DeserializeOwned + Default>(value: Value) -> anyhow::Result<T> {
    if value.is_null() {
        Ok(T::default())
    } else {
        payload(value)
    }
}

fn thread_result(configured: &SessionConfiguredEvent) -> Value {
    json!({
        "thread": {
            "id": configured.thread_id.to_string(),
            "name": configured.thread_name,
            "preview": "",
            "cwd": configured.cwd,
            "model": configured.model,
            "initialMessages": configured.initial_messages,
            "rolloutPath": configured.rollout_path,
        }
    })
}

async fn write_messages(
    mut messages: mpsc::UnboundedReceiver<RuntimeMessage>,
) -> anyhow::Result<()> {
    let mut stdout = tokio::io::stdout();
    while let Some(message) = messages.recv().await {
        let mut encoded = serde_json::to_vec(&message)?;
        encoded.push(b'\n');
        stdout.write_all(&encoded).await?;
        stdout.flush().await?;
    }
    Ok(())
}
