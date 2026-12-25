Pod::Spec.new do |s|
  s.name           = 'NavaPlayer'
  s.version        = '1.0.0'
  s.summary        = 'Native FairPlay HLS audio player for Mesedoboz'
  s.description    = 'AVPlayer + AVContentKeySession (FairPlay) with lock screen controls'
  s.license        = 'MIT'
  s.author         = 'nbrt-t'
  s.homepage       = 'https://github.com/nbrt-t/mesedoboz'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: 'https://github.com/nbrt-t/mesedoboz.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
