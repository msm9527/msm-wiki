const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const root = path.resolve(__dirname, '..')
const workflows = [
  '.github/workflows/daily-build-msm.yml',
  '.github/workflows/daily-build-msm-beta.yml',
]

test('binary image contains the managed networking runtime', () => {
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile.binary'), 'utf8')

  assert.match(dockerfile, /apt-get install -y --no-install-recommends/)
  for (const dependency of [
    'bash',
    'gnupg',
    'iproute2',
    'iperf3',
    'iptables',
    'libcap2-bin',
    'mtr-tiny',
    'nftables',
    'procps',
    'traceroute',
    'wireguard-go',
    'wireguard-tools',
    'openresolv',
  ]) {
    assert.match(dockerfile, new RegExp(`\\n\\s+${dependency} \\\\`), `${dependency} must be installed`)
  }
  assert.match(dockerfile, /for command in bash ip sysctl iptables ip6tables nft wg wg-quick wireguard-go/)
  assert.match(dockerfile, /MSM_DOCKER="1"/)
  assert.match(dockerfile, /exec msm serve -p /)
  assert.match(dockerfile, /https:\/\/127\.0\.0\.1:\$\{MSM_PORT\}\/api\/v1\/version/)
  assert.doesNotMatch(dockerfile, /EXPOSE [^\n]*\b6666\b/)
})

test('release image jobs enable QEMU before Buildx and publish 64-bit platforms only', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const docker = source.slice(source.indexOf('\n  docker:\n'), source.indexOf('\n  upload:\n'))
    const qemu = docker.indexOf('uses: docker/setup-qemu-action@v3')
    const buildx = docker.indexOf('uses: docker/setup-buildx-action@v3')

    assert.notEqual(qemu, -1, `${workflow} docker job must configure QEMU`)
    assert.notEqual(buildx, -1, `${workflow} docker job must configure Buildx`)
    assert.ok(qemu < buildx, `${workflow} docker job must configure QEMU before Buildx`)
    assert.match(docker, /file: \.\/Dockerfile\.binary/)
    assert.match(docker, /platforms: linux\/amd64,linux\/arm64\b/)
    assert.doesNotMatch(docker, /platforms: [^\n]*linux\/arm\/v[67]/)
  }
})

// Compose and container exec use the Docker CLI inside the manager image.
test('release images include executable Docker CLI and Compose from the source pin', () => {
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile.binary'), 'utf8')
  assert.match(dockerfile, /FROM \$\{MSM_DOCKER_CLI_IMAGE\} AS docker-cli/)
  assert.match(dockerfile, /COPY --from=docker-cli \/usr\/local\/bin\/docker \/usr\/local\/bin\/docker/)
  assert.match(dockerfile, /COPY --from=docker-cli [^\n]*cli-plugins\/docker-compose/)
  assert.match(dockerfile, /RUN docker --version && docker compose version/)
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const docker = source.slice(source.indexOf('\n  docker:\n'), source.indexOf('\n  upload:\n'))
    assert.match(docker, /name: Checkout 镜像运行依赖的源版本[\s\S]*?ref: \$\{\{ needs\.prepare\.outputs\.commit_sha \}\}/)
    assert.match(docker, /MSM_DOCKER_CLI_IMAGE=\$\{\{ steps\.docker_cli\.outputs\.image/)
    assert.match(docker, /outputs: type=image,push=true,oci-mediatypes=false,compression=gzip/)
    assert.match(docker, /docker --version\n\s+docker compose version/)
    assert.match(docker, /msm __extract-mdns/)
    assert.match(docker, /grep -q "GORM local compatibility patch" \/usr\/share\/doc\/msm\/THIRD_PARTY_NOTICES\.md; then\n\s+test -s \/usr\/share\/doc\/msm\/licenses\/GORM-MIT\.txt/)
    assert.match(docker, /grep -q "GIN-MIT\.txt" \/usr\/share\/doc\/msm\/THIRD_PARTY_NOTICES\.md; then\n\s+test -s \/usr\/share\/doc\/msm\/licenses\/GIN-MIT\.txt/)
    assert.match(docker, /grep -q "CAST-MIT\.txt" \/usr\/share\/doc\/msm\/THIRD_PARTY_NOTICES\.md; then\n\s+test -s \/usr\/share\/doc\/msm\/licenses\/CAST-MIT\.txt/)
    assert.match(docker, /grep -q "CADDY-APACHE-2\.0\.txt" \/usr\/share\/doc\/msm\/THIRD_PARTY_NOTICES\.md; then\n\s+test -s \/usr\/share\/doc\/msm\/licenses\/CADDY-APACHE-2\.0\.txt/)
  }
})
