#!/bin/sh
set -eu

release_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
desktop_app=${DSH_DESKTOP_APP_DIR:-}
if [ -z "$desktop_app" ] && [ "$(uname -s)" = Darwin ] && command -v mdfind >/dev/null 2>&1; then
  desktop_app=$(mdfind 'kMDItemFSName == "DeepSeek Harness.app"' | head -n 1)
fi
dsh_command=${DSH_BIN:-}
if [ -z "$dsh_command" ] && [ -n "$desktop_app" ] && [ -x "$desktop_app/Contents/Resources/runtime/cli/bin/dsh" ]; then
  dsh_command="$desktop_app/Contents/Resources/runtime/cli/bin/dsh"
fi
if [ -z "$dsh_command" ]; then
  dsh_command=$(command -v dsh || :)
fi
if [ ! -x "$dsh_command" ]; then
  echo 'DeepSeek Harness CLI was not found. Set DSH_BIN or use the Desktop Plugins panel.' >&2
  exit 1
fi
export PNPM_CONFIG_OFFLINE=true
export PNPM_CONFIG_IGNORE_SCRIPTS=true

case "$1" in
  install)
    archive="$release_dir/dsh-scholar-mode-1.9.0.tgz"
    if [ ! -f "$archive" ]; then
      echo 'The plugin archive is missing. Keep the release folder together when copying it.' >&2
      exit 1
    fi
    if [ "$("$dsh_command" --version | tail -n 1)" != '0.2.3-alpha.4' ]; then
      echo 'This plugin package requires DeepSeek Harness Desktop 0.2.3-alpha.4.' >&2
      exit 1
    fi
    node=${DSH_NODE_BIN:-}
    if [ -n "$desktop_app" ]; then
      dependencies="$desktop_app/Contents/Resources/runtime/primary-runtime/dependencies"
      if [ -z "$node" ] && [ -x "$dependencies/node/bin/node" ]; then
        node="$dependencies/node/bin/node"
      fi
      if [ -z "${SCHOLAR_PYTHON:-}" ] && [ -x "$dependencies/python/bin/python3" ]; then
        export SCHOLAR_PYTHON="$dependencies/python/bin/python3"
      fi
    fi
    if [ -z "$node" ]; then node=$(command -v node || :); fi
    if [ ! -x "$node" ]; then
      echo 'The Desktop Node runtime was not found. Set DSH_DESKTOP_APP_DIR or DSH_NODE_BIN.' >&2
      exit 1
    fi
    data=${DSH_HOME:-"$HOME/.dsh"}
    case "$data" in
      '~') data="$HOME" ;;
      '~/'*) data="$HOME/${data#\~/}" ;;
    esac
    if [ ! -f "$data/profiles/desktop/package.json" ]; then
      echo 'Open DeepSeek Harness Desktop once to initialize the target profile.' >&2
      exit 1
    fi
    "$node" "$release_dir/plugin/rag/bootstrap.cjs" "$data/scholar-rag"
    exec "$dsh_command" plugin --profile desktop add "file:$archive" --offline --ignore-scripts
    ;;
  uninstall)
    exec "$dsh_command" plugin --profile desktop remove dsh-scholar-mode
    ;;
  *)
    echo 'Usage: manage.sh install|uninstall' >&2
    exit 2
    ;;
esac
