# Setup plan
Implementation pending; these are prerequisites, not working installation commands.
1. Use a dedicated development account/environment and a target test repository.
2. Install Git, a supported Node.js LTS, GitHub CLI or selected authenticated GitHub client, and Codex CLI from official sources. Verify versions and local authentication. Unity and recording tools are target-project prerequisites only.
3. Clone Anvil. Once M0 exists, install locked dependencies and run unit tests.
4. Create local configuration outside the tracked tree; choose workspace root, allowed repositories, approved actor IDs, timeouts and verification hooks.
5. Verify dry-run discovers only approved jobs; run a harmless test issue manually, inspect branch/PR/report.
6. Enable polling only after authorization, isolation and cancellation tests pass. Configure OS-native service or supervisor after interactive setup; no elevated privileges.
7. Keep PC awake and connected. For rendered video, use a separately validated graphics-capable session.
## Multi-PC setup (planned)
- Install Controller and Worker on the first PC, Worker only on the second PC. Each Worker needs Git, agent authentication and relevant project tools.
- Configure the Controller's private LAN/VPN endpoint, TLS and unique revocable worker credentials; enroll each Worker explicitly. Configure local repository allowlists, workspace roots, capabilities and trusted verification commands independently per machine.
- Workers initiate registration and polling; they need no inbound listener. Restrict the Controller listener to trusted private-network clients, without public port forwarding. Keep the Controller database local.
- Validate two concurrent independent test jobs and simulated disconnect/restart before enabling unattended execution. Do not assign dependent work until predecessors are confirmed complete.
No public inbound port forwarding is required. Exact commands will be added after implementation and local validation.
