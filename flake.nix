{
  description = "Elin treasure map finder: offline image matching + pathfinding, shipped as a static web page";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      # Small helper scripts, exposed both as `nix run .#<name>` and on PATH in the dev shell.
      scriptsFor =
        pkgs:
        let
          inherit (pkgs) lib stdenv;
        in
        {
          # Save the clipboard image as test-maps/<unix-seconds>.png (Wayland; macOS uses pngpaste).
          paste-map = pkgs.writeShellApplication {
            name = "paste-map";
            runtimeInputs = [
              pkgs.coreutils
            ]
            ++ lib.optionals stdenv.hostPlatform.isLinux [
              pkgs.wl-clipboard
              pkgs.gnugrep
            ]
            ++ lib.optionals stdenv.hostPlatform.isDarwin [ pkgs.pngpaste ];
            text = ''
              dir="''${1:-test-maps}"
              mkdir -p "$dir"
              out="$dir/$(date +%s).png"
            ''
            + (
              if stdenv.hostPlatform.isDarwin then
                ''
                  pngpaste "$out"
                ''
              else
                ''
                  if ! wl-paste --list-types | grep -qx 'image/png'; then
                    echo "clipboard has no PNG image" >&2
                    exit 1
                  fi
                  wl-paste --type image/png > "$out"
                ''
            )
            + ''
              echo "$out"
            '';
          };

          # Download the unlabeled reference world map if it isn't already there.
          fetch-world-map = pkgs.writeShellApplication {
            name = "fetch-world-map";
            runtimeInputs = [
              pkgs.curl
              pkgs.coreutils
            ];
            text = ''
              mkdir -p assets
              out=assets/Elin_Global_Map.png
              if [ -s "$out" ]; then
                echo "$out already exists"
                exit 0
              fi
              curl -fL --retry 3 -o "$out" https://ylvapedia.wiki/images/f/fb/Elin_Global_Map.png
              echo "$out"
            '';
          };

          # Losslessly shrink PNGs (screenshots, generated assets) in place.
          crush-pngs = pkgs.writeShellApplication {
            name = "crush-pngs";
            runtimeInputs = [ pkgs.oxipng ];
            text = ''
              if [ "$#" -eq 0 ]; then
                echo "usage: crush-pngs FILE..." >&2
                exit 1
              fi
              oxipng -o 4 --strip safe "$@"
            '';
          };

          # Serve a directory (default dist/) over http for testing the built page.
          serve = pkgs.writeShellApplication {
            name = "serve";
            runtimeInputs = [ pkgs.static-web-server ];
            text = ''
              static-web-server --port "''${PORT:-8080}" --root "''${1:-dist}" --directory-listing true
            '';
          };
        };
    in
    {
      packages = forAllSystems (pkgs: scriptsFor pkgs);

      apps = forAllSystems (
        pkgs:
        builtins.mapAttrs (name: drv: {
          type = "app";
          program = "${drv}/bin/${name}";
        }) (scriptsFor pkgs)
      );

      formatter = forAllSystems (pkgs: pkgs.nixfmt);

      devShells = forAllSystems (
        pkgs:
        let
          inherit (pkgs) lib stdenv;

          # Prototyping / experimenting with computer vision outside the browser.
          python = pkgs.python3.withPackages (
            ps: with ps; [
              numpy
              scipy
              opencv4
              scikit-image
              pillow
              matplotlib
              ipython
            ]
          );
        in
        {
          default = pkgs.mkShell {
            packages =
              (with pkgs; [
                # --- Web app (TypeScript + Vite + Vitest, see docs/webapp.md) ---
                nodejs_22
                typescript
                typescript-language-server
                vscode-langservers-extracted # html/css/json/eslint language servers
                prettier
                biome

                # --- Image tooling (tools/*.js shell out to `magick`) ---
                imagemagick
                oxipng
                pngquant
                exiftool

                # --- CV prototyping ---
                python
                pyright
                ruff

                # --- Optional Rust → WASM path for a faster matcher ---
                cargo
                rustc
                rust-analyzer
                clippy
                rustfmt
                lld
                wasm-pack
                wasm-bindgen-cli
                binaryen # wasm-opt

                # --- General utilities ---
                jq
                curl
                just
                watchexec
                hyperfine # benchmark the matcher (target: < 1 s per map)
                static-web-server
                git
                nixfmt
                nil # Nix language server
              ])
              ++ lib.optionals stdenv.hostPlatform.isLinux [ pkgs.wl-clipboard ]
              ++ lib.optionals stdenv.hostPlatform.isDarwin [ pkgs.pngpaste ]
              ++ builtins.attrValues (scriptsFor pkgs);

            shellHook = ''
              # Local npm binaries (vite, vitest, tsc from package.json) take priority.
              export PATH="$PWD/node_modules/.bin:$PATH"
              # Keep npm's global installs inside the project instead of the read-only store.
              export NPM_CONFIG_PREFIX="$PWD/.npm-global"
              export PATH="$NPM_CONFIG_PREFIX/bin:$PATH"
            '';
          };
        }
      );
    };
}
