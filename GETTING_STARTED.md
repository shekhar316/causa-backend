# Getting Started - Causa Agentic Platform

Run the Causa demo on a local kind cluster and watch an alert turn into a GitHub issue and a pull request.

## Demos

| Demo | Folder | What it shows |
|---|---|---|
| **Quarkus RCA** | [`quarkus-rca`](quarkus-rca/) | Full Causa stack plus a chaos workload. Alerts trigger the diagnostic flow. The optional performance agent raises config PRs.  |

## 1. Prerequisites

Tools: `kind`, `kubectl`, `helm`, `docker` (or `podman`), `git`, `python3`.

You also need:

- **A GitHub repository** that holds the code of the app the demo runs, and a **GitHub PAT** with write access to it. Causa opens issues and PRs there.
- **An LLM**: Vertex AI (Claude)

Fine-grained PAT permissions, scoped to the repository:

| Permission | Access |
|---|---|
| Contents | Read and write |
| Pull requests | Read and write |
| Issues | Read and write |
| Actions | Read-only |
| Metadata | Read-only |

## 2. Configure

```bash
git clone https://github.com/causaai/causa-demos.git
git checkout bobathon/multi-agent-orchestration
cd causa-demos/quarkus-rca

cp tokens.env.example tokens.env
cp llm.env.example llm.env
```

### `tokens.env`

```bash
GITHUB_TOKEN=<your PAT>
```

Without a token the stack still starts, but no issue or PR is created.

### `llm.env`

Pick one provider. Details and credential steps: [docs/llm-setup.md](quarkus-rca/docs/llm-setup.md).

| Variable | `vertex-ai-anthropic` | Remarks | 
|---|---|---|
| `LLM_PROVIDER` | required | NA |
| `LLM_MODEL_NAME` | required  | `claude-sonnet-4-6`, sonnet/opus <= 4.7 |
| `VERTEX_PROJECT_ID` | required | NA |
| `VERTEX_LOCATION` | required | `us-east5` | 
| `GOOGLE_APPLICATION_CREDENTIALS` | required  | ~/.config/gcloud/application_default_credentials.json |

---

Do not commit `tokens.env` or `llm.env`.

### Image overrides (Optional, Not Required For Demo)

`images.env` is loaded on every run. Edit it to change the container images, for example `CAUSA_BACKEND_IMAGE`. An empty value uses the installer default.

## 3. Run the demo

```bash
./demo.sh \
  --target kind \
  --performance-agent-enabled true \
  --perf-agent-demo-repo-url "[your_repo]" \
  --enable-scm-agent-retry
```

Typical run time is about 4 minutes. The script:

1. Clones the installer and writes your token and options into its manifests
2. Installs Causa Backend, MCP servers, Prometheus with alert rules, Jafra, and PostgreSQL
3. Deploys `quarkus-perf` with chaos scenarios and a load generator
4. Pushes your LLM settings to Causa Backend
5. Starts port-forwards (`30001` backend, `30005` MCP) and writes MCP config for Bob and Claude Code

### Options

| Flag | Default | Description |
|---|---|---|
| `--target TARGET` | `kind` | Platform: `kind` or `openshift`. |
| `-n NAMESPACE` | `causa-rca` | Namespace for the stack and workload. |
| `--performance-agent-enabled true\|false` | installer value | Turn the performance agent timer on or off. |
| `--perf-agent-demo-repo-url URL` | installer value | Repository the performance agent writes issues and PRs to. |
| `--enable-scm-agent-retry` | off | Make the scm agent always raise a new PR instead of reusing an existing one. |
| `--skill-path DIR` | none | Install the `causa-rca` skill, for example `~/.bob/skills` or `~/.claude/skills`. |
| `--skip-installer` | off | Reuse an already deployed stack. The three options above are ignored. |
| `--skip-workload` | off | Do not deploy `quarkus-perf` and the load generator. |
| `--installer-url`, `--installer-branch` | `causaai/installer`, `main` | Installer source. |
| `--chaos-lab-url`, `--chaos-lab-branch` | `causaai/chaos-lab`, `main` | Workload source. |
| `-t` | | Clean up. Keeps the cluster. |
| `--delete-cluster` | | With `-t`, also delete the kind cluster. |
| `-h` | | Help. |

Examples:

```bash
# Diagnostic flow only
./demo.sh

# Add the performance flow, writing to your own repository
./demo.sh --performance-agent-enabled true \
          --perf-agent-demo-repo-url https://github.com/<owner>/<repo>

# Always raise a fresh PR on every run
./demo.sh --enable-scm-agent-retry
```

### Onboard your workloads

The demo workload (`quarkus-perf`) is already set up. For your own workloads, the two flows get the target repository from different places.

#### Diagnostic flow: label and annotation on the pod

Add both to the **pod template** of your Deployment. The label opts the pod in to the alert rules. The annotation tells Causa where to open the issue and PR.

```yaml
spec:
  template:
    metadata:
      labels:
        causa.ai/monitoring: "true"
      annotations:
        repository_url: https://github.com/<owner>/<repo>
```

Or patch an existing Deployment (this restarts its pods):

```bash
kubectl patch deployment <name> -n <namespace> --type merge -p \
  '{"spec":{"template":{"metadata":{"labels":{"causa.ai/monitoring":"true"},"annotations":{"repository_url":"https://github.com/<owner>/<repo>"}}}}}'
```

Verify on the running pod:

```bash
kubectl get pod <pod-name> -n <namespace> -o jsonpath='{.metadata.labels.causa\.ai/monitoring}{"\n"}'
kubectl get pod <pod-name> -n <namespace> -o jsonpath='{.metadata.annotations.repository_url}{"\n"}'
```

For the demo workload:

```bash
kubectl get pod -n causa-rca -l app=quarkus-perf \
  -o jsonpath='{.items[0].metadata.annotations.repository_url}{"\n"}'
```

Without `repository_url` the alert is accepted and diagnosed, but **no issue or PR is created**. Annotations only work on kind. OpenShift does not allow them.

#### Performance flow: repository set on Causa Backend

The performance agent does not read the pod. It uses one repository from the `causa-config` ConfigMap. If you did not pass `--perf-agent-demo-repo-url` to `demo.sh`, change it on the running cluster, then restart Causa Backend so it picks up the new value:

```bash
kubectl patch configmap causa-config -n causa-rca --type merge -p \
  '{"data":{"CAUSA_ORCHESTRATOR_DEMO2_REPOSITORY_URL":"https://github.com/<owner>/<repo>"}}'

kubectl rollout restart deployment/causa-backend -n causa-rca
kubectl rollout status deployment/causa-backend -n causa-rca
```

To turn the performance agent on the same way, set `CAUSA_ORCHESTRATOR_PERFORMANCE_AGENT_ENABLED` to `"true"` in the same patch. You can also change `..._POLL_INTERVAL` this way (default `10m`).

Check the value the backend is using:

```bash
kubectl get configmap causa-config -n causa-rca \
  -o jsonpath='{.data.CAUSA_ORCHESTRATOR_DEMO2_REPOSITORY_URL}{"\n"}'
```

A restart clears the in-memory duplicate tracking, so a finding that was already handled can be raised again.

#### Limitations

- **Performance flow uses one repository.** All config PRs go to the single `CAUSA_ORCHESTRATOR_DEMO2_REPOSITORY_URL`, whatever workload the finding is for. Workloads from several repositories are not supported yet. A workload to repository mapping is in progress.
- **The PAT must reach every target repository.** `GITHUB_TOKEN` needs the permissions listed in [Prerequisites](#1-prerequisites) on each repository you use. If it cannot access the repository, issue creation fails with `HTTP 404` or `403` and no PR is opened.
- **Diagnostic flow is per workload.** Each workload can point to a different repository through its annotation, but one PAT has to cover all of them.
- **Performance flow does not use the pod annotation.** Setting `repository_url` on a pod has no effect on it.


## 4. See it work

`quarkus-perf` fills its heap under load and is OOMKilled within about 3 to 5 minutes. Alerts then flow as described in [workflow.md](workflow.md#1-diagnostic-flow).

```bash
kubectl get pods -n causa-rca -w
```

Expected result:

1. A new issue `[Causa] Diagnosis: quarkus-perf` in your repository
2. A pull request on a `causa/fix-...` branch that links the issue

You do not have to wait for an alert. Trigger a run by hand:

```bash
curl -s -X POST http://localhost:30001/api/v1/webhooks/alerts \
  -H 'Content-Type: application/json' \
  -d '{"labels":{"alertname":"CausaAppOOMKilled","namespace":"causa-rca","pod":"<pod>","container":"quarkus-perf","app":"quarkus-perf","repository_url":"https://github.com/<owner>/<repo>"}}'
```

Get `<pod>` with `kubectl get pods -n causa-rca -l app=quarkus-perf`. If the port-forward is not running: `kubectl port-forward svc/causa-backend 30001:8080 -n causa-rca &`.

## View logs

| What | Command |
|---|---|
| Causa Backend, live | `kubectl logs -n causa-rca deploy/causa-backend -f` |
| Workflow steps only | `kubectl logs -n causa-rca deploy/causa-backend \| grep -E 'RUN_|STEP_|ISSUE_|GITHUB_ISSUE|GATEWAY_|POLL_|ALERT_WEBHOOK'` |
| MCP tool calls | `kubectl logs -n causa-rca deploy/causa-backend \| grep 'TOOL '` |
| Prometheus alerts | `kubectl get prometheusrule causa-rca-alerts -n causa-rca` |
| Demo script | `quarkus-rca/demo.log` |
| Installer | `quarkus-rca/artifacts/installer/install.log` |

Log markers:

| Marker | Meaning |
|---|---|
| `ALERT_WEBHOOK` | Alert received. A warning here means `repository_url` is missing or an alert was skipped. |
| `RUN_START` / `RUN_END` | One workflow run. `RUN_END` shows `status` and duration. |
| `STEP_START` / `STEP_END` | One step. A `STEP_START` with no end is where a run is stuck. |
| `GATEWAY_INVOKE` | An agent was called. |
| `TOOL EXECUTED` / `TOOL BLOCKED` | An MCP tool call, and the tool policy result. |
| `GITHUB_ISSUE_SUCCESS` | Issue created. The URL is in the line. |
| `GITHUB_ISSUE_SKIPPED` | No token or no valid `repository_url`. No issue, no PR. |
| `STEP_FAIL` | A step failed. The `reason` field says why. |
| `POLL_TICK` | Performance agent timer fired. |
| `DUPLICATE` | The finding or alert was already handled. |

A healthy run looks like this:

```text
RUN_START  runId=ab12cd34 workflow=DEMO_1 trigger=ALERT ...
STEP_START runId=ab12cd34 step=1/3 type=agent  name=diagnosis-agent
STEP_END   runId=ab12cd34 step=1/3 name=diagnosis-agent outcome=ok
STEP_START runId=ab12cd34 step=2/3 type=action name=create_github_issue
ISSUE_CREATED runId=ab12cd34 ref=https://github.com/<owner>/<repo>/issues/7
STEP_START runId=ab12cd34 step=3/3 type=agent  name=scm-agent
STEP_END   runId=ab12cd34 step=3/3 name=scm-agent outcome=ok
RUN_END    runId=ab12cd34 workflow=DEMO_1 status=SUCCEEDED
```

Performance flow: set `--performance-agent-enabled true`, then look for `POLL_TICK` every 10 minutes. Most ticks end `NO_ACTION`.

## Troubleshooting

| Symptom | Check |
|---|---|
| No issue and no PR | Look for `GITHUB_ISSUE_SKIPPED`. Set `GITHUB_TOKEN` in `tokens.env` and `repository_url` on the pod. |
| `HTTP 404` or `403` on issue creation | The PAT cannot write to the repository, or the URL is wrong. |
| No alert reaches Causa | `kubectl get prometheusrule -n causa-rca`. Confirm the pod has `causa.ai/monitoring: "true"`. |
| `agent ... failed` in `STEP_FAIL` | LLM setup. Re-check `llm.env`. |
| `localhost:30001` does not answer | Restart the port-forward shown above. |

## Clean up

```bash
./demo.sh -t                  # remove the stack, keep the kind cluster
./demo.sh -t --delete-cluster # also delete the kind cluster
```
