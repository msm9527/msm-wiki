#!/usr/bin/env bash
set -euo pipefail

REPO=""
RELEASE_TAG=""
ASSET_DIR="."
TARGET_SHA=""
DRAFT_NOTES="Preparing release artifacts."
CLOBBER="false"
MAX_ATTEMPTS="${UPLOAD_MAX_ATTEMPTS:-5}"
RETRY_DELAY="${UPLOAD_RETRY_DELAY:-2}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo)
      REPO="${2:-}"
      shift 2
      ;;
    --tag)
      RELEASE_TAG="${2:-}"
      shift 2
      ;;
    --dir)
      ASSET_DIR="${2:-}"
      shift 2
      ;;
    --target)
      TARGET_SHA="${2:-}"
      shift 2
      ;;
    --draft-notes)
      DRAFT_NOTES="${2:-}"
      shift 2
      ;;
    --clobber)
      CLOBBER="true"
      shift
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

if [ -z "$REPO" ] || [ -z "$RELEASE_TAG" ]; then
  echo "Usage: $0 --repo <owner/repo> --tag <release-tag> --dir <directory> [--target <sha>] [--draft-notes <notes>] [--clobber]" >&2
  exit 2
fi

if [ ! -d "$ASSET_DIR" ]; then
  echo "Asset directory does not exist: ${ASSET_DIR}" >&2
  exit 1
fi

run_with_retry() {
  local label="$1"
  shift
  local attempt=1
  local delay="$RETRY_DELAY"
  local output=""
  while true; do
    if output="$("$@" 2>&1)"; then
      if [ -n "$output" ]; then
        printf '%s\n' "$output"
      fi
      return 0
    fi
    if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
      printf '%s\n' "$output" >&2
      echo "${label} failed after ${MAX_ATTEMPTS} attempts" >&2
      return 1
    fi
    echo "${label} failed (attempt ${attempt}/${MAX_ATTEMPTS}): ${output}; retrying in ${delay}s..." >&2
    if [ "$delay" -gt 0 ]; then
      sleep "$delay"
      delay=$((delay * 2))
    fi
    attempt=$((attempt + 1))
  done
}

ensure_release_exists() {
  local attempt=1
  local delay="$RETRY_DELAY"
  local output=""
  while true; do
    if output="$(gh release view "$RELEASE_TAG" --repo "$REPO" 2>&1)"; then
      return 0
    fi
    if printf '%s' "$output" | grep -qi 'release not found'; then
      local create_args=(release create "$RELEASE_TAG" --repo "$REPO" --draft --title "$RELEASE_TAG" --notes "$DRAFT_NOTES")
      if [ -n "$TARGET_SHA" ]; then
        create_args+=(--target "$TARGET_SHA")
      fi
      run_with_retry "create draft release ${RELEASE_TAG}" gh "${create_args[@]}"
      return 0
    fi
    if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
      printf '%s\n' "$output" >&2
      echo "inspect release ${RELEASE_TAG} failed after ${MAX_ATTEMPTS} attempts" >&2
      return 1
    fi
    echo "inspect release ${RELEASE_TAG} failed (attempt ${attempt}/${MAX_ATTEMPTS}): ${output}; retrying in ${delay}s..." >&2
    if [ "$delay" -gt 0 ]; then
      sleep "$delay"
      delay=$((delay * 2))
    fi
    attempt=$((attempt + 1))
  done
}

ensure_release_exists

primary_files=()
manifest_files=()
while IFS= read -r file; do
  [ -f "$file" ] || continue
  base="$(basename "$file")"
  case "$base" in
    SHA256SUMS|source.json|*-source.json)
      manifest_files+=("$file")
      ;;
    *)
      primary_files+=("$file")
      ;;
  esac
done < <(LC_ALL=C find "$ASSET_DIR" -maxdepth 1 -type f | LC_ALL=C sort)

all_files=("${primary_files[@]}" "${manifest_files[@]}")
if [ "${#all_files[@]}" -eq 0 ]; then
  echo "No release assets found in ${ASSET_DIR}" >&2
  exit 1
fi

upload_flags=(--repo "$REPO")
if [ "$CLOBBER" = "true" ]; then
  upload_flags+=(--clobber)
fi

for file in "${all_files[@]}"; do
  base="$(basename "$file")"
  run_with_retry "upload ${base} to ${RELEASE_TAG}" \
    gh release upload "$RELEASE_TAG" "$file" "${upload_flags[@]}"
done
