# Makes a tiny Xcode project holding the widget tests, with the xcodeproj gem that comes with CocoaPods.
#   ruby project.rb <folder>
require 'xcodeproj'
dir = File.expand_path(ARGV.fetch(0))
here = __dir__
project = Xcodeproj::Project.new(File.join(dir, 'WidgetTests.xcodeproj'))
target = project.new_target(:ui_test_bundle, 'WidgetTests', :ios, '17.0')
target.add_file_references([project.main_group.new_file(File.join(here, 'WidgetTests.swift'))])
target.build_configurations.each do |c|
  c.build_settings.merge!('PRODUCT_BUNDLE_IDENTIFIER' => 'com.insightwellness.widgettests', 'GENERATE_INFOPLIST_FILE' => 'YES',
    'SWIFT_VERSION' => '5.0', 'CODE_SIGN_IDENTITY' => '-', 'CODE_SIGN_STYLE' => 'Manual', 'PRODUCT_NAME' => 'WidgetTests')
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_test_target(target)
scheme.save_as(project.path, 'WidgetTests', true)
