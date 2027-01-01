#!/usr/bin/env ruby
require 'yaml'
require 'date'
require 'time'
require 'digest'
require 'open3'
require 'tmpdir'
require 'uri'

app, version, source = ARGV
abort '배포 인수가 잘못되었습니다.' unless %w[monitor split draw remote].include?(app) && version&.match?(/\A[0-9.]+\z/)
bucket = 'runners-downloads'
origin = "https://download.runners.im/#{app}"
manifests = %w[latest-mac.yml latest.yml latest-linux.yml]
manifests << 'appcast.xml' if app == 'split'
artifacts = Dir.children(source).select do |name|
  name.match?(/\A[A-Za-z0-9_.+-]+\z/) && name.match?(/-#{Regexp.escape(version)}[.-]/) &&
    File.file?(File.join(source, name))
end.sort
abort '설치 파일이 없습니다.' if artifacts.empty?

aliases = case app
          when 'split'
            {
              'split-macos.dmg' => "Split-#{version}.dmg",
              'split-windows-x64-setup.exe' => "Split-#{version}-windows-x64-setup.exe",
              'split-linux-x86_64.AppImage' => "Split-#{version}-linux-x86_64.AppImage",
              'split-linux-amd64.deb' => "Split-#{version}-linux-amd64.deb"
            }
          when 'draw'
            {
              'draw-macos-arm64.dmg' => "Draw-#{version}-mac-arm64.dmg",
              'draw-macos-x64.dmg' => "Draw-#{version}-mac-x64.dmg",
              'draw-windows-x64-setup.exe' => "draw-#{version}-windows-x64-setup.exe",
              'draw-linux-x86_64.AppImage' => "draw-#{version}-linux-x86_64.AppImage",
              'draw-linux-amd64.deb' => "draw-#{version}-linux-amd64.deb"
            }
          when 'monitor'
            {
              'monitor-macos-arm64.dmg' => "Monitor-#{version}-mac-arm64.dmg",
              'monitor-macos-x64.dmg' => "Monitor-#{version}-mac-x64.dmg",
              'monitor-windows-x64-setup.exe' => "monitor-#{version}-windows-x64-setup.exe",
              'monitor-linux-x86_64.AppImage' => "monitor-#{version}-linux-x86_64.AppImage",
              'monitor-linux-amd64.deb' => "monitor-#{version}-linux-amd64.deb",
              'monitor-linux-x86_64.rpm' => "monitor-#{version}-linux-x86_64.rpm"
            }
          when 'remote'
            {
              'remotrol-macos-arm64.dmg' => "Remotrol-#{version}-mac-arm64.dmg",
              'remotrol-macos-x64.dmg' => "Remotrol-#{version}-mac-x64.dmg",
              'remotrol-windows-x64-setup.exe' => "remotrol-#{version}-windows-x64-setup.exe",
              'remotrol-linux-x86_64.AppImage' => "remotrol-#{version}-linux-x86_64.AppImage",
              'remotrol-linux-amd64.deb' => "remotrol-#{version}-linux-amd64.deb"
            }
          else
            {}
          end

def run(*command)
  abort "명령 실패: #{command[0]} #{command[1]}" unless system(*command)
end

def file_path(files, path)
  abort '목록의 설치 파일 이름이 잘못되었습니다.' unless path.is_a?(String)
  name = URI::DEFAULT_PARSER.unescape(path)
  abort "목록에 올릴 파일이 없습니다: #{path}" unless files.include?(name)
  name
end

# 미공개 판: 그 판의 태그가 없고, 공개 업데이트 목록도 그 판을 가리키지 않는 판(사용자 답 2A, 2026-12-31).
# 출시가 중간에 멈춰 판 폴더에 파일만 남은 경우, 다시 돌릴 때 서명 파일처럼 만들 때마다 바뀌는 파일을 덮어쓸 수 있게 한다.
# 손님이 받은 적이 있을 수 있는 판(태그 또는 목록이 있음)은 지금처럼 덮어쓰지 않고 멈춘다.
def unreleased?(origin, manifests, version)
  repository = ENV.fetch('GITHUB_REPOSITORY', '')
  abort '태그를 확인할 저장소 이름(GITHUB_REPOSITORY)이 없습니다.' if repository.empty?
  refs, status = Open3.capture2('gh', 'api', "repos/#{repository}/git/matching-refs/tags/v#{version}",
                                '--jq', '.[].ref')
  abort '태그를 확인하지 못했습니다.' unless status.success?
  return false if refs.split("\n").include?("refs/tags/v#{version}")

  manifests.none? do |manifest|
    body, code = Open3.capture2('curl', '--silent', '--show-error', '--retry', '3', '--write-out', '\n%{http_code}',
                                "#{origin}/#{manifest}")
    http = body.lines.last.to_s.strip
    abort "공개 목록을 확인하지 못했습니다: #{manifest}" unless code.success? && %w[200 403 404].include?(http)
    next false unless http == '200'

    text = body.lines[0...-1].join
    if manifest == 'appcast.xml'
      text.include?("/#{version}/")
    else
      YAML.safe_load(text, permitted_classes: [Time, Date]).to_h['version'].to_s == version
    end
  end
end

aliases.each do |name, versioned|
  original = File.join(source, file_path(artifacts, versioned))
  fixed = File.join(source, name)
  unless File.file?(fixed) && File.size(fixed) == File.size(original) &&
         Digest::SHA512.file(fixed) == Digest::SHA512.file(original)
    abort "고정 이름의 파일이 판별 파일과 다릅니다: #{name}"
  end
end

Dir.mktmpdir('runners-downloads-') do |stage|
  manifests.each do |manifest|
    input = File.join(source, manifest)
    output = File.join(stage, manifest)
    if manifest == 'appcast.xml'
      zip = file_path(artifacts, "Split-#{version}-mac.zip")
      xml = File.read(input)
      replaced = xml.sub(/(<enclosure url=")[^"]+"/, "\\1#{origin}/#{version}/#{zip}\"")
      abort 'appcast에 서명된 설치 파일 주소가 없습니다.' if xml == replaced || !replaced.include?('sparkle:edSignature=')
      File.write(output, replaced)
      next
    end

    info = YAML.safe_load(File.read(input), permitted_classes: [Time, Date])
    entries = info.fetch('files')
    abort "변경 내역 또는 파일 목록이 비어 있습니다: #{manifest}" if info.fetch('releaseNotes').strip.empty? || entries.empty?
    entries.each do |entry|
      name = file_path(artifacts, entry.fetch('url'))
      artifact = File.join(source, name)
      if name.end_with?('.dmg')
        # dmg 는 목록을 만든 뒤 공증 표시가 덧붙어 크기 · 해시가 바뀐다(2.6.123102 에서 확인).
        # 업데이트는 zip 으로만 받으므로, dmg 칸은 실제로 올리는 파일 값으로 고쳐 적는다.
        entry['size'] = File.size(artifact)
        entry['sha512'] = Digest::SHA512.file(artifact).base64digest
      end
      abort "목록의 크기가 다릅니다: #{name}" unless File.size(artifact) == entry.fetch('size')
      abort "목록의 해시가 다릅니다: #{name}" unless Digest::SHA512.file(artifact).base64digest == entry.fetch('sha512')
      entry['url'] = "#{version}/#{name}"
    end
    info['path'] = "#{version}/#{file_path(artifacts, info['path'])}" if info['path']
    info['releaseDate'] = info['releaseDate'].iso8601(3) if info['releaseDate'].is_a?(Time)
    File.write(output, YAML.dump(info))
  end

  unreleased_cache = nil
  artifacts.each do |name|
    artifact = File.join(source, name)
    key = "#{app}/#{version}/#{name}"
    checksum = Digest::SHA256.file(artifact).base64digest
    uploaded = system('aws', 's3api', 'put-object', '--bucket', bucket, '--key', key, '--body', artifact,
                      '--if-none-match', '*', '--checksum-sha256', checksum,
                      '--cache-control', 'public, max-age=31536000, immutable', out: File::NULL)
    next if uploaded

    stored, status = Open3.capture2('aws', 's3api', 'head-object', '--bucket', bucket, '--key', key,
                                    '--checksum-mode', 'ENABLED', '--query', '[ChecksumSHA256,ETag]', '--output', 'text')
    abort "기존 판별 파일을 읽지 못했습니다: #{name}" unless status.success?
    stored_checksum, etag = stored.split("\t").map(&:strip)
    next if stored_checksum == checksum

    unreleased_cache = unreleased?(origin, manifests, version) if unreleased_cache.nil?
    abort "기존 판별 파일의 내용이 다릅니다(공개된 판이라 덮어쓰지 않음): #{name}" unless unreleased_cache
    # 읽은 그 파일일 때만 바꾼다(--if-match). 그 사이 누가 바꿨으면 실패한다.
    run('aws', 's3api', 'put-object', '--bucket', bucket, '--key', key, '--body', artifact,
        '--if-match', etag, '--checksum-sha256', checksum,
        '--cache-control', 'public, max-age=31536000, immutable', out: File::NULL)
    warn "::warning::미공개 판이라 판 폴더 파일을 덮어썼습니다: #{name}"
  end

  id = ENV.fetch('DOWNLOAD_CF_ID', '')
  unless id.empty?
    # 판 폴더는 캐시를 1년 둔다. 지우고 다시 올린 판이면 옛 파일이 캐시에 남아 아래 확인이 틀린다
    # (2.6.123103 서명 파일, 2027-01-01). 확인 전에 그 판 폴더만 비운다. 출시 역할은 비우기 상태를 읽을 수 없어
    # 아래 확인이 다를 때 30초씩 10번까지 다시 받는다.
    run('aws', 'cloudfront', 'create-invalidation', '--distribution-id', id,
        '--paths', "/#{app}/#{version}/*", out: File::NULL)
  end

  downloaded = File.join(stage, 'downloaded')
  artifacts.each do |name|
    artifact = File.join(source, name)
    same = false
    11.times do |attempt|
      sleep 30 if attempt.positive?
      run('curl', '--fail', '--silent', '--show-error', '--retry', '3', '--output', downloaded,
          "#{origin}/#{version}/#{name}")
      same = File.size(downloaded) == File.size(artifact) &&
             Digest::SHA512.file(downloaded) == Digest::SHA512.file(artifact)
      break if same || id.empty?
    end
    abort "공개 주소의 파일이 다릅니다: #{name}" unless same
  end

  aliases.each_key do |name|
    run('aws', 's3', 'cp', File.join(source, name), "s3://#{bucket}/#{app}/#{name}",
        '--cache-control', 'no-cache', '--only-show-errors')
  end

  manifests.each do |name|
    run('aws', 's3', 'cp', File.join(stage, name), "s3://#{bucket}/#{app}/#{name}",
        '--cache-control', 'no-cache', '--only-show-errors')
  end

  if id.empty?
    warn '::warning::CloudFront 배포 번호가 없어 업데이트 목록과 고정 이름의 캐시 무효화만 건너뜁니다.'
  else
    run('aws', 'cloudfront', 'create-invalidation', '--distribution-id', id,
        '--paths', *(manifests + aliases.keys).map { |name| "/#{app}/#{name}" })
  end
end
