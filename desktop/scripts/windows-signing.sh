# Sourced by the Git Bash packaging step to preserve argument boundaries.
mode="${WINDOWS_SIGNING:-auto}"
if [[ "$mode" == auto ]]; then
  if [[ -n "${WIN_CSC_LINK:-}" ]]; then mode=pfx; else mode=unsigned; fi
fi
if [[ "$mode" != pfx ]]; then
  unset WIN_CSC_LINK WIN_CSC_KEY_PASSWORD
  export CSC_IDENTITY_AUTO_DISCOVERY=false
fi
case "$mode" in
  unsigned)
    echo "::warning::UNSIGNED Windows build. No Authenticode identity selected or available."
    echo "Windows **UNSIGNED**" >> "$GITHUB_STEP_SUMMARY"
    ;;
  pfx) required=(WIN_CSC_LINK WIN_CSC_KEY_PASSWORD) ;;
  azure) required=(AZURE_TENANT_ID AZURE_CLIENT_ID AZURE_CLIENT_SECRET AZURE_SIGN_ENDPOINT AZURE_SIGN_ACCOUNT AZURE_SIGN_PROFILE WIN_PUBLISHER_NAME) ;;
  sslcom) required=(ESIGNER_STOREPASS ESIGNER_TOTP ESIGNER_CREDENTIAL_ID WIN_PUBLISHER_NAME) ;;
  *) echo "::error::Unknown Windows signing mode"; exit 1 ;;
esac
if [[ "$mode" != unsigned ]]; then
  for key in "${required[@]}"; do
    if [[ -z "${!key:-}" ]]; then
      echo "::error::UNSIGNED — missing $key for $mode. Packaging stopped."
      echo "Windows **UNSIGNED** (missing $key)" >> "$GITHUB_STEP_SUMMARY"
      exit 1
    fi
  done
  if [[ "$mode" != sslcom ]]; then EXTRA_WIN_ARGS+=(-c.extends=./build/require-signature.yml); fi
fi
case "$mode" in
  azure)
    EXTRA_WIN_ARGS+=(
      "-c.win.azureSignOptions.publisherName=$WIN_PUBLISHER_NAME"
      "-c.win.azureSignOptions.endpoint=$AZURE_SIGN_ENDPOINT"
      "-c.win.azureSignOptions.codeSigningAccountName=$AZURE_SIGN_ACCOUNT"
      "-c.win.azureSignOptions.certificateProfileName=$AZURE_SIGN_PROFILE"
    )
    ;;
  sslcom)
    curl -fsSL --retry 3 https://repo.maven.apache.org/maven2/net/jsign/jsign/7.2/jsign-7.2.jar -o "$RUNNER_TEMP/jsign-7.2.jar"
    EXTRA_WIN_ARGS+=(
      "-c.win.signtoolOptions.publisherName=$WIN_PUBLISHER_NAME"
      -c.extends=./build/sslcom.yml
    )
    ;;
esac
echo "mode=$mode" >> "$GITHUB_OUTPUT"
