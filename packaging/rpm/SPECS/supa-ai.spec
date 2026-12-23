%define debug_package %{nil}

Name:           supa-ai
Version:        2.0.0
Release:        3%{?dist}
Summary:        Supa AI - Native desktop app + TUI coding agent (Claude Code style)
License:        MIT
URL:            https://github.com/sakibnjr/supa-ai
Source0:        %{name}-%{version}.tar.gz
Vendor:         Md Najmus Sakib Nahid

# GUI app (Electron) needs common desktop libs; TUI binary is self-contained
Requires:       ollama >= 0.1
Recommends:     git nodejs
Recommends:     libgtk3 libnss3 libasound2 libgbm1
Suggests:       cloudflared

BuildArch:      x86_64
BuildRequires:  nodejs >= 22
BuildRequires:  npm
BuildRequires:  unzip

%description
Supa AI is a native desktop app (Electron) + standalone TUI coding agent, written in TypeScript.
Same UI and functionality on Windows and Linux: sidebar with projects/sessions, centered
composer, live tool trace, inline permission cards (allow/deny), and 37 agent tools operating
directly on your project folder - shell, file read/write, SEARCH/REPLACE patches, git,
glob/grep, test runner, web search, image generation, and more.

The GUI app starts its own server in-process on 127.0.0.1:3210 and opens a native window.
Config at ~/.config/supa-ai/. Powered by local Ollama (localhost:11434).

%prep
%autosetup -n %{name}-%{version}

%build
npm run build
npm run build:cli:cjs
# Build the native Linux desktop app (downloads Electron runtime if needed)
node packaging/electron/build-app-linux.mjs || echo "WARN: GUI app build skipped"

%install
mkdir -p %{buildroot}%{_bindir}
mkdir -p %{buildroot}%{_libdir}/%{name}/app
mkdir -p %{buildroot}%{_datadir}/applications
mkdir -p %{buildroot}%{_datadir}/icons/hicolor/256x256/apps
mkdir -p %{buildroot}%{_datadir}/%{name}
mkdir -p %{buildroot}%{_sysconfdir}/%{name}

# Native desktop app (Electron) — primary GUI
if [ -d dist/app/supa-ai-linux-x64 ]; then
  cp -r dist/app/supa-ai-linux-x64/* %{buildroot}%{_libdir}/%{name}/app/
  chmod 755 %{buildroot}%{_libdir}/%{name}/app/supa-ai
  chmod 4755 %{buildroot}%{_libdir}/%{name}/app/chrome-sandbox 2>/dev/null || true
  # GUI launcher
  cat > %{buildroot}%{_bindir}/supa-ai << 'EOF'
#!/usr/bin/env bash
exec /usr/lib/supa-ai/app/supa-ai "$@"
EOF
  chmod +x %{buildroot}%{_bindir}/supa-ai
  # Icon
  cp packaging/electron/icon.png %{buildroot}%{_datadir}/icons/hicolor/256x256/apps/supa-ai.png 2>/dev/null || true
  # Desktop entry (app menu)
  cat > %{buildroot}%{_datadir}/applications/%{name}.desktop << 'EOF'
[Desktop Entry]
Name=Supa AI
Comment=Autonomous AI coding agent (native app)
Exec=/usr/bin/supa-ai
Icon=supa-ai
Type=Application
Categories=Development;Utility;
Terminal=false
StartupNotify=true
EOF
fi

# Standalone TUI binary (self-contained, Node SEA) for terminal use
if [ -f dist/linux/supa-ai ]; then
  install -m 0755 dist/linux/supa-ai %{buildroot}%{_bindir}/supa-ai-tui
fi
# Fallback wrapper if SEA binary was not built: use node + bundled cli.cjs
if [ ! -f dist/linux/supa-ai ]; then
  install -d %{buildroot}%{_datadir}/%{name}/dist
  cp dist/cli.cjs %{buildroot}%{_datadir}/%{name}/dist/cli.cjs
  cat > %{buildroot}%{_bindir}/supa-ai-tui << 'EOF'
#!/usr/bin/env bash
exec node /usr/share/supa-ai/dist/cli.cjs "$@"
EOF
  chmod +x %{buildroot}%{_bindir}/supa-ai-tui
fi

# Optional web UI binary
if [ -f dist/linux/supa-ai-web ]; then
  install -m 0755 dist/linux/supa-ai-web %{buildroot}%{_bindir}/supa-ai-web
fi

# Web UI static assets
if [ -d dist/linux/public ]; then
  cp -r dist/linux/public %{buildroot}%{_datadir}/%{name}/public
fi

# Reference sources
cp -r src package.json README.md %{buildroot}%{_datadir}/%{name}/ 2>/dev/null || true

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
  "compactThreshold": 12,
  "projects": [],
  "userName": "Md Najmus Sakib Nahid"
}
EOF

# Systemd unit for optional web UI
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
%attr(4755, root, root) %{_libdir}/%{name}/app/chrome-sandbox
%{_libdir}/%{name}/app/
%{_datadir}/applications/%{name}.desktop
%{_datadir}/icons/hicolor/256x256/apps/supa-ai.png
%{_unitdir}/%{name}-web.service
%config(noreplace) %{_sysconfdir}/%{name}/config.json
%{_datadir}/%{name}/
%{_bindir}/supa-ai-web

%changelog
* Sat Mar 15 2026 Supa AI <sakibnjr@users.noreply.github.com> - 2.0.0-3
- Primary app is now the native Electron GUI (same UI as Windows) at /usr/bin/supa-ai
- TUI available as supa-ai-tui, optional web UI as supa-ai-web
- Desktop entry + hicolor icon, systemd unit for web UI
