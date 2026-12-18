Pod::Spec.new do |s|
  s.name           = 'DokilNfc'
  s.version        = '1.0.0'
  s.summary        = 'Dokil touch on iPhone: Nearby Interaction for distance, MultipeerConnectivity for the exchange'
  s.author         = 'Dokil'
  s.homepage       = 'https://github.com/TyronVT/dokil'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'NearbyInteraction', 'MultipeerConnectivity', 'CryptoKit'
  s.source_files   = '**/*.swift'
end
