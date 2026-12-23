%define debug_package %{nil}

Name:           supa-ai
Version:        2.0.0
Vendor:         Md Najmus Sakib Nahid
Release:        2%{?dist}
Summary:        Supa AI — Standalone TUI Coding Agent (Claude Code style)
License:        MIT
URL:            https://github.com/sakibnjr/supa-ai
Source0:        %{name}-%{version}.tar.gz

# The standalone binary bundles Node.js (Node SEA) — no runtime Node.js dependency
Requires:       ollama >= 0.1
Recommends:     git nodejs
Suggests:       cloudflared

BuildArch:      x86_64
BuildRequires:  nodejs >= 22
BuildRequires:  npm

%description
Supa AI is a complete standalone terminal app (Claude Code / Codex style) written in TypeScript.
Full-screen TUI with rich markdown rendering, live tool visualization, streaming output,
inline permission prompts, and 37 agent tools: shell, file editing (SEARCH/REPLACE patches),
git integration, glob/grep, test runner, web search, image generation, and more.

Ships as a single self-contained binary (Node SEA) — no Node.js install needed.
Config at ~/.config/supa-ai/. Powered by local Ollama (localhost:11434).

An optional web UI (supa-ai-web) is also included for browser-based chat on port 3003.

%prep
%autosetup -n %{name}-%{version}

%build
# Build the standalone Linux binary via Node SEA (needs to run on Linux)
node packaging/linux/build-bin.mjs
npm run typecheck

%install
mkdir -p %{buildroot}%{_bindir}
mkdir -p %{buildroot}%{_datadir}/%{name}
mkdir -p %{buildroot}%{_datadir}/applications
mkdir -p %{buildroot}%{_sysconfdir}/%{name}

# Standalone TUI binary (primary app — self-contained, no Node.js needed)
install -m 0755 dist/linux/supa-ai %{buildroot}%{_bindir}/supa-ai
# Optional web UI binary
install -m 0755 dist/linux/supa-ai-web %{buildroot}%{_bindir}/supa-ai-web

# Web UI static assets (for supa-ai-web)
cp -r dist/linux/public %{buildroot}%{_datadir}/%{name}/public

# Source/bundles for reference
cp -r src package.json README.md %{buildroot}%{_datadir}/%{name}/ 2>/dev/null || true

# Terminal launcher wrapper (ensures TTY for the TUI)
cat > %{buildroot}%{_bindir}/supa-ai-tui << 'EOF'
#!/usr/bin/env bash
# Launch Supa AI TUI in the current terminal
exec /usr/bin/supa-ai "$@"
EOF
chmod +x %{buildroot}%{_bindir}/supa-ai-tui

# Desktop entry — opens in a terminal emulator
cat > %{buildroot}%{_datadir}/applications/%{name}.desktop << 'EOF'
[Desktop Entry]
Name=Supa AI
Comment=Standalone TUI Coding Agent (Claude Code style)
Exec=supa-ai
Type=Application
Icon=utilities-terminal
Categories=Development;Utility;
Terminal=true
StartupNotify=true
EOF

# Web UI desktop entry (optional browser UI)
cat > %{buildroot}%{_datadir}/applications/%{name}-web.desktop << 'EOF'
[Desktop Entry]
Name=Supa AI Web UI
Comment=Browser-based chat UI on http://localhost:3003
Exec=supa-ai-web
Type=Application
Icon=supa-ai
Categories=Development;Utility;
Terminal=false
StartupNotify=true
EOF

# Default config
cat > %{buildroot}%{_sysconfdir}/%{name}/config.json << 'EOF'
{
  "endpoint": "http://localhost:11434",
  "model": "huihui_ai/qwen3.6-abliterated:35b",
  "permissionMode": "auto",
  "enableThinking": false,
  "enableTools": true,
  "workingDirectory": "~",
  "contextWindow": 8192,
  "compactThreshold": 12
}
EOF

# Systemd service for optional web UI
mkdir -p %{buildroot}%{_unitdir}
cat > %{buildroot}%{_unitdir}/%{name}-web.service << 'EOF'
[Unit]
Description=Supa AI Web UI (port 3003)
After=network.target ollama.service
Wants=ollama.service

[Service]
Type=simple
WorkingDirectory=%{_datadir}/%{name}
Environment="PORT=3003"
Environment="ENDPOINT_URL=http://localhost:11434"
ExecStart=%{_bindir}/supa-ai-web
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

%files
%license LICENSE
%doc README.md
%{_bindir}/supa-ai
%{_bindir}/supa-ai-tui
%{_bindir}/supa-ai-web
%{_datadir}/applications/%{name}.desktop
%{_datadir}/applications/%{name}-web.desktop
%{_datadir}/%{name}/
%{_unitdir}/%{name}-web.service
%config(noreplace) %{_sysconfdir}/%{name}/config.json

%changelog
* Sat Mar 15 2026 Supa AI <sakibnjr@users.noreply.github.com> - 2.0.0-2
- Primary app is now the standalone TUI binary (Node SEA, self-contained ELF)
- supa-ai = TUI coding agent, supa-ai-web = optional browser UI
- Desktop entries: terminal launcher + web launcher
- Systemd unit for optional web UI
