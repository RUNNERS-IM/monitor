#!/usr/bin/env bash
set -euo pipefail

files=${1:?}
version=${2:?}
prefix=monitor
: "${DOWNLOAD_BUCKET:?}" "${DOWNLOAD_CF_ID:?}"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

# GitHub에는 옛 앱이 읽는 원래 목록을 올리고, 새 주소에서만 판 폴더를 가리키게 한다.
manifests=(latest-mac.yml latest.yml latest-linux.yml)
for name in "${manifests[@]}"; do
  awk -v version="$version" '
    /^([[:space:]]*- )?([[:space:]]*)(url|path): / {
      sub(/: /, ": " version "/")
      found = 1
    }
    { print }
    END { if (!found) exit 1 }
  ' "$files/$name" > "$stage/$name"
  grep -q '^releaseNotes:' "$stage/$name"
done

aliases=()
for file in "$files"/*; do
  name=${file##*/}
  case "$name" in
    latest*.yml|latest.json) continue ;;
    *-"$version"-*)
      key="$prefix/$version/$name"
      checksum=$(openssl dgst -sha256 -binary "$file" | openssl base64 -A)
      if ! aws s3api put-object --bucket "$DOWNLOAD_BUCKET" --key "$key" --body "$file" \
        --if-none-match '*' --checksum-sha256 "$checksum" \
        --cache-control 'public, max-age=31536000, immutable' >/dev/null; then
        echo "저장된 판 파일과 같은지 확인합니다: $name"
      fi
      actual=$(aws s3api head-object --bucket "$DOWNLOAD_BUCKET" --key "$key" \
        --checksum-mode ENABLED --query ChecksumSHA256 --output text)
      test "$actual" = "$checksum"
      ;;
    *) aliases+=("$file") ;;
  esac
done

paths=()
for file in "${aliases[@]}"; do
  name=${file##*/}
  aws s3 cp "$file" "s3://$DOWNLOAD_BUCKET/$prefix/$name" --cache-control no-cache --only-show-errors
  paths+=("/$prefix/$name")
done

for name in "${manifests[@]}"; do
  aws s3 cp "$stage/$name" "s3://$DOWNLOAD_BUCKET/$prefix/$name" --cache-control no-cache --only-show-errors
  paths+=("/$prefix/$name")
done

aws cloudfront create-invalidation --distribution-id "$DOWNLOAD_CF_ID" --paths "${paths[@]}"
