#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 4 ]]; then
  echo "usage: $0 <version> <target> <input_tar_gz> <output_apx>" >&2
  exit 1
fi

VERSION="$1"
RAW_TARGET="$2"
INPUT_TARBALL="$3"
OUTPUT_APX="$4"

case "${RAW_TARGET}" in
  linux-amd64|linux-amd64-musl)
    TARGET="linux-amd64"
    ;;
  linux-arm64|linux-arm64-musl)
    TARGET="linux-arm64"
    ;;
  *)
    echo "error: unsupported Panabit APX target: ${RAW_TARGET} (expected linux-amd64[-musl] or linux-arm64[-musl])" >&2
    exit 1
    ;;
esac

if [[ -z "${VERSION}" ]] || [[ "${VERSION}" =~ [[:space:]\"\'\\] ]]; then
  echo "error: invalid version string: ${VERSION}" >&2
  exit 1
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE_DIR="${SCRIPT_DIR}/template"
PANABIT_TEXT_ENCODING="GB18030"

if [[ ! -f "${INPUT_TARBALL}" ]]; then
  echo "error: input tarball not found: ${INPUT_TARBALL}" >&2
  exit 1
fi

for cmd in tar gzip iconv sh; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo "error: required command not found: ${cmd}" >&2
    exit 1
  fi
done

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "${WORK_DIR}"' EXIT

PKG_DIR="${WORK_DIR}/pkg"
STAGE_DIR="${WORK_DIR}/stage"

mkdir -p "${PKG_DIR}" "${STAGE_DIR}"
tar -xzf "${INPUT_TARBALL}" -C "${PKG_DIR}"

if [[ ! -f "${PKG_DIR}/msm" ]]; then
  echo "error: msm binary is required in ${INPUT_TARBALL}" >&2
  exit 1
fi

if [[ -f "${PKG_DIR}/msm-edge" ]]; then
  echo "error: legacy msm-edge binary must not be packaged into Panabit APX" >&2
  exit 1
fi

cp -R "${TEMPLATE_DIR}/." "${STAGE_DIR}/"
rm -f "${STAGE_DIR}/bin/.gitkeep" "${STAGE_DIR}/bin/msm" "${STAGE_DIR}/bin/msm.gz"
find "${STAGE_DIR}" -name '.DS_Store' -delete

# Store compressed binary payload (bin/msm.gz) so Panabit's 100MB /usr/ramdisk
# and 128MB /usr/panabit partitions never run out of space during install/upgrade;
# afterinstall extracts it atomically into /usr/panalog/msm/bin/msm.
mkdir -p "${STAGE_DIR}/bin"
gzip -9 -n -c "${PKG_DIR}/msm" > "${STAGE_DIR}/bin/msm.gz"
chmod 0644 "${STAGE_DIR}/bin/msm.gz"

mkdir -p "${STAGE_DIR}/share/doc/msm"
for notice in THIRD_PARTY_NOTICES.md OSS_PROVENANCE.md; do
  if [[ -f "${PKG_DIR}/${notice}" ]]; then
    install -m 0644 "${PKG_DIR}/${notice}" "${STAGE_DIR}/share/doc/msm/${notice}"
  fi
done
if [[ -d "${PKG_DIR}/licenses" ]]; then
  cp -R "${PKG_DIR}/licenses" "${STAGE_DIR}/share/doc/msm/"
fi

render_template_placeholders() {
  local src="$1"
  local dst="$2"
  sed \
    -e "s|__APP_VERSION__|${VERSION}|g" \
    -e "s|__APP_TARGET__|${TARGET}|g" \
    "${src}" > "${dst}"
}

render_template_placeholders "${TEMPLATE_DIR}/app.inf" "${STAGE_DIR}/app.inf"
render_template_placeholders "${TEMPLATE_DIR}/preinstall" "${STAGE_DIR}/preinstall"

# Verify app.inf contract (Panabit ajax_app_store parses app.inf via `awk -F "="`
# so blank lines or comment lines would emit malformed JSON entries).
if grep -Eq '^[[:space:]]*$|^[[:space:]]*#|__APP_[A-Z_]+__' "${STAGE_DIR}/app.inf"; then
  echo "error: rendered app.inf contains blank lines, comments, or unresolved placeholders" >&2
  exit 1
fi

for req_key in app_id app_name app_cname app_version app_target app_desc app_width app_height; do
  if ! grep -Eq "^${req_key}=\"[^\"]+\"$" "${STAGE_DIR}/app.inf"; then
    echo "error: app.inf missing required key: ${req_key}" >&2
    exit 1
  fi
done

if grep -q '__APP_[A-Z_]+__' "${STAGE_DIR}/preinstall"; then
  echo "error: preinstall contains unresolved placeholders" >&2
  exit 1
fi

chmod 0755 \
  "${STAGE_DIR}/preinstall" \
  "${STAGE_DIR}/afterinstall" \
  "${STAGE_DIR}/afteruninstall" \
  "${STAGE_DIR}/appctrl" \
  "${STAGE_DIR}/web/cgi/ajax_msm" \
  "${STAGE_DIR}/web/cgi/webmain"

# Validate POSIX shell syntax before GB18030 conversion.
for script in \
  "${STAGE_DIR}/preinstall" \
  "${STAGE_DIR}/afterinstall" \
  "${STAGE_DIR}/afteruninstall" \
  "${STAGE_DIR}/appctrl" \
  "${STAGE_DIR}/web/cgi/ajax_msm" \
  "${STAGE_DIR}/web/cgi/webmain"; do
  sh -n "${script}"
done

convert_text_file() {
  local file_path="$1"
  local temp_path="${file_path}.iconv"

  iconv -f UTF-8 -t "${PANABIT_TEXT_ENCODING}" "${file_path}" > "${temp_path}"
  iconv -f "${PANABIT_TEXT_ENCODING}" -t UTF-8 "${temp_path}" >/dev/null
  mv "${temp_path}" "${file_path}"
}

convert_panabit_text_files() {
  local file_path
  local files=(
    "${STAGE_DIR}/app.inf"
    "${STAGE_DIR}/preinstall"
    "${STAGE_DIR}/web/cgi/ajax_msm"
    "${STAGE_DIR}/web/cgi/webmain"
    "${STAGE_DIR}/web/html/main.html"
    "${STAGE_DIR}/web/html/server_config.html"
    "${STAGE_DIR}/web/html/server_log.html"
  )

  for file_path in "${files[@]}"; do
    if [[ -f "${file_path}" ]]; then
      convert_text_file "${file_path}"
    fi
  done
}

convert_panabit_text_files

# Re-verify shell syntax of GB18030-encoded scripts.
for script in "${STAGE_DIR}/preinstall" "${STAGE_DIR}/web/cgi/ajax_msm" "${STAGE_DIR}/web/cgi/webmain"; do
  sh -n "${script}"
done

mkdir -p "$(dirname -- "${OUTPUT_APX}")"
TMP_APX="${WORK_DIR}/output.apx"

# Use fast outer gzip (-1) because bin/msm.gz is already gzip -9 compressed.
if tar --help 2>/dev/null | grep -q -- '--sort'; then
  COPYFILE_DISABLE=1 tar --sort=name -cf - -C "${STAGE_DIR}" . | gzip -1 -n > "${TMP_APX}"
else
  COPYFILE_DISABLE=1 tar -cf - -C "${STAGE_DIR}" . | gzip -1 -n > "${TMP_APX}"
fi

# Post-build archive contract verification.
ARCHIVE_LIST="$(tar -tzf "${TMP_APX}")"
for required_entry in \
  ./app.inf \
  ./app.png \
  ./appctrl \
  ./preinstall \
  ./afterinstall \
  ./afteruninstall \
  ./bin/msm.gz \
  ./web/cgi/webmain \
  ./web/cgi/ajax_msm \
  ./web/html/main.html \
  ./web/html/server_config.html \
  ./web/html/server_log.html; do
  if ! printf '%s\n' "${ARCHIVE_LIST}" | grep -Fx "${required_entry}" >/dev/null; then
    echo "error: generated APX missing required entry: ${required_entry}" >&2
    exit 1
  fi
done

if printf '%s\n' "${ARCHIVE_LIST}" | grep -Eq '^\./bin/msm$|msm-edge|\.gitkeep|\.DS_Store'; then
  echo "error: generated APX contains forbidden uncompressed/legacy/junk entry" >&2
  exit 1
fi

mv -f "${TMP_APX}" "${OUTPUT_APX}"
