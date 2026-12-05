Pod::Spec.new do |s|
  s.name           = 'InsightLiveActivity'
  s.version        = '1.0.0'
  s.summary        = 'The workout Live Activity and Dynamic Island for Insight.'
  s.description    = 'Starts, updates and ends the workout Live Activity, and applies its buttons.'
  s.author         = ''
  s.homepage       = 'https://github.com/willgeiken1/wellnesstracker'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '17.0' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '*.swift'
end
