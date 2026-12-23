%define debug_package %{nil}

Name:           supa-ai
Version:        2.0.0
Release:        1%{?dist}
Summary:        Autonomous AI Agent + Coding CLI (Web UI + Terminal)
License:        MIT
URL:            https://github.com/sakibnjr/supa-ai
Source0:        %{name}-%{version}.tar.gz

Requires:       nodejs >= 22
Recommends:     ollama
Suggests:       git

BuildArch:      noarch
BuildRequires:  nodejs >= 22
BuildRequires:  npm

%description
Supa AI is a dual-mode autonomous AI agent written in TypeScript:
- Web UI on http://localhost:3003 (chat, image generation, web tools, security audits)
- Coding CLI (Codex/Claude Code style) with 37 tools: shell, file editing,
  SEARCH/REPLACE patches, git integration, glob/grep, test runner

Runs natively on Node.js 22+ with zero runtime npm dependencies.
Config lives at ~/.config/supa-ai/. Powered by local Ollama (localhost:11434).

%prep
%autosetup -n %{name}-%{version}

%build
npm ci --ignore-scripts || npm install --ignore-scripts
npm run typecheck
npm run build
npm run build:cli

%install
mkdir -p %{buildroot}%{_bindir}
mkdir -p %{buildroot}%{_datadir}/%{name}
mkdir -p %{buildroot}%{_unitdir}
mkdir -p %{buildroot}%{_datadir}/applications
mkdir -p %{buildroot}%{_sysconfdir}/%{name}

# Main app files
cp -r dist src public package.json README.md LICENSE* %{buildroot}%{_datadir}/%{name}/ 2>/dev/null || true
cp -r dist src public package.json %{buildroot}%{_datadir}/%{name}/

# CLI wrapper script
cat > %{buildroot}%{_bindir}/supa-ai << 'EOF'
#!/usr/bin/env bash
# Supa AI CLI — autonomous coding agent
APP_DIR="%{_datadir}/%{name}"
cd "$APP_DIR"
exec node "$APP_DIR/dist/cli.mjs" "$@"
EOF
chmod +x %{buildroot}%{_bindir}/supa-ai

# Web UI wrapper script
cat > %{buildroot}%{_bindir}/supa-ai-web << 'EOF'
#!/usr/bin/env bash
# Supa AI Web UI — starts the SSE server on port 3003
APP_DIR="%{_datadir}/%{name}"
cd "$APP_DIR"
export PORT="${PORT:-3003}"
exec node "$APP_DIR/dist/server.mjs"
EOF
chmod +x %{buildroot}%{_bindir}/supa-ai-web

# Systemd service for the web UI
cat > %{buildroot}%{_unitdir}/%{name}.service << 'EOF'
[Unit]
Description=Supa AI Web UI Server (port 3003)
After=network.target ollama.service
Wants=ollama.service

[Service]
Type=simple
User=%{name}
Group=%{name}
WorkingDirectory=%{_datadir}/%{name}
Environment="PORT=3003"
Environment="NODE_ENV=production"
ExecStart=%{_bindir}/supa-ai-web
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

# Desktop entry (launches web UI in browser)
cat > %{buildroot}%{_datadir}/applications/%{name}.desktop << 'EOF'
[Desktop Entry]
Name=Supa AI
Comment=Autonomous AI Agent — Web UI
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

%pre
getent group %{name} >/dev/null || groupadd -r %{name}
getent passwd %{name} >/dev/null || \
  useradd -r -g %{name} -d %{_datadir}/%{name} -s /sbin/nologin \
  -c "Supa AI service user" %{name}

%post
%systemd_post %{name}.service

%preun
%systemd_preun %{name}.service

%postun
%systemd_postun_with_restart %{name}.service

%files
%license LICENSE
%doc README.md
%{_bindir}/supa-ai
%{_bindir}/supa-ai-web
%{_unitdir}/%{name}.service
%{_datadir}/applications/%{name}.desktop
%{_datadir}/%{name}/
%config(noreplace) %{_sysconfdir}/%{name}/config.json

%changelog
* Sat Mar 15 2026 Supa AI <sakibnjr@users.noreply.github.com> - 2.0.0-1
- Initial Fedora RPM package
- Web UI + Coding CLI (37 tools) bundled as dist/server.mjs + dist/cli.mjs
- Systemd service for web UI on port 3003
- Desktop entry for GUI launch
