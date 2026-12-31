const fs = require('node:fs');
const path = require('node:path');
const { withEntitlementsPlist, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

/*
 * The workout Live Activity and Dynamic Island, and the Home Screen and Lock Screen widgets
 * (modules/insight-live-activity). Adds the widget extension target
 * "LiveActivity" (bundle <app>.LiveActivity, the same target and bundle the earlier expo-live-activity plugin made, so
 * EAS credentials carry over), copies its Swift files and Plus Jakarta Sans into ios/LiveActivity, and compiles the
 * button intents into the app too: a LiveActivityIntent runs in the app's process. The app and the extension share the
 * App Group group.<bundle id>, where the app leaves what the widgets draw and the Water widget leaves its taps. The
 * phone-only variant leaves this plugin out (app.config.js).
 *
 * The Xcode project steps follow expo-live-activity 0.4.2's plugin (MIT, Software Mansion).
 */

const TARGET = 'LiveActivity';
const DEPLOYMENT_TARGET = '17.0';
const GROUP = 'Embed Foundation Extensions';
const MODULE = path.join(__dirname, '..', 'modules', 'insight-live-activity');
const SWIFT = [
  path.join(MODULE, 'ios', 'WorkoutActivityAttributes.swift'),
  path.join(MODULE, 'ios', 'InsightWidgetShared.swift'),
  // Inside the pod's folder, under its non-recursive *.swift: Expo's fingerprint covers them there, so a change to a widget
  // is a new native version and never reaches an older build as an update.
  path.join(MODULE, 'ios', 'widget', 'InsightWidgetArt.swift'),
  path.join(MODULE, 'ios', 'widget', 'InsightWidgetViews.swift'),
  path.join(MODULE, 'ios', 'widget', 'InsightWidgets.swift'),
  path.join(MODULE, 'widget', 'WorkoutActivityViews.swift'),
  path.join(MODULE, 'widget', 'WorkoutLooks.swift'),
  path.join(MODULE, 'widget', 'WorkoutLiveActivity.swift'),
  path.join(MODULE, 'widget', 'WorkoutButton.swift'),
  path.join(MODULE, 'widget', 'WorkoutIntents.swift'),
];
/** Also compiled into the app, so the system can run the buttons there. */
const APP_SWIFT = ['WorkoutIntents.swift'];
const FONTS = ['600SemiBold', '700Bold', '800ExtraBold'].map(weight => ({ dir: weight, file: `PlusJakartaSans_${weight}.ttf` }));

function fontPath({ dir, file }) {
  return path.join(path.dirname(require.resolve('@expo-google-fonts/plus-jakarta-sans/package.json')), dir, file);
}

const plist = body => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}</dict>
</plist>
`;

const APP_GROUPS = 'com.apple.security.application-groups';
/** The App Group the app shares with its widgets: InsightWidgetStore.group in Swift works out the same name. */
const appGroup = bundleIdentifier => `group.${bundleIdentifier}`;

/** Writes ios/LiveActivity and returns the files the target builds. */
function writeFiles(dir, group) {
  fs.mkdirSync(dir, { recursive: true });
  for (const file of SWIFT) fs.copyFileSync(file, path.join(dir, path.basename(file)));
  for (const font of FONTS) fs.copyFileSync(fontPath(font), path.join(dir, font.file));
  fs.writeFileSync(path.join(dir, 'Info.plist'), plist(`\t<key>NSExtension</key>
\t<dict>
\t\t<key>NSExtensionPointIdentifier</key>
\t\t<string>com.apple.widgetkit-extension</string>
\t</dict>
\t<key>UIAppFonts</key>
\t<array>
${FONTS.map(f => `\t\t<string>${f.file}</string>\n`).join('')}\t</array>
`));
  fs.writeFileSync(path.join(dir, `${TARGET}.entitlements`), plist(`\t<key>${APP_GROUPS}</key>\n\t<array>\n\t\t<string>${group}</string>\n\t</array>\n`));
  return { swift: SWIFT.map(f => path.basename(f)), fonts: FONTS.map(f => f.file), other: ['Info.plist'] };
}

const unquote = value => (typeof value === 'string' ? value.replace(/^"(.*)"$/, '$1') : value);

function targetExists(project) {
  return Object.values(project.pbxNativeTargetSection()).some(t => t && typeof t === 'object' && unquote(t.name) === TARGET);
}

function addTarget(project, { bundleIdentifier, version, buildNumber, files }) {
  const settings = {
    PRODUCT_NAME: '"$(TARGET_NAME)"',
    SWIFT_VERSION: '5.0',
    TARGETED_DEVICE_FAMILY: '"1,2"',
    INFOPLIST_FILE: `${TARGET}/Info.plist`,
    CURRENT_PROJECT_VERSION: `"${buildNumber}"`,
    IPHONEOS_DEPLOYMENT_TARGET: `"${DEPLOYMENT_TARGET}"`,
    PRODUCT_BUNDLE_IDENTIFIER: `"${bundleIdentifier}"`,
    GENERATE_INFOPLIST_FILE: '"YES"',
    INFOPLIST_KEY_CFBundleDisplayName: TARGET,
    INFOPLIST_KEY_NSHumanReadableCopyright: '""',
    MARKETING_VERSION: `"${version}"`,
    CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${TARGET}.entitlements"`,
    APPLICATION_EXTENSION_API_ONLY: '"YES"',
    SKIP_INSTALL: '"YES"',
    LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
  };
  const configurations = project.addXCConfigurationList(
    ['Debug', 'Release'].map(name => ({ name, isa: 'XCBuildConfiguration', buildSettings: { ...settings } })),
    'Release', `Build configuration list for PBXNativeTarget "${TARGET}"`);
  const product = project.addProductFile(TARGET, {
    basename: `${TARGET}.appex`, group: GROUP, explicitFileType: 'wrapper.app-extension',
    settings: { ATTRIBUTES: ['RemoveHeadersOnCopy'] }, includeInIndex: 0, path: `${TARGET}.appex`, sourceTree: 'BUILT_PRODUCTS_DIR',
  });
  const uuid = project.generateUuid();
  const target = {
    uuid,
    pbxNativeTarget: {
      isa: 'PBXNativeTarget', name: TARGET, productName: TARGET, productReference: product.fileRef,
      productType: '"com.apple.product-type.app-extension"', buildConfigurationList: configurations.uuid,
      buildPhases: [], buildRules: [], dependencies: [],
    },
  };
  project.addToPbxNativeTargetSection(target);
  project.addToPbxProjectSection(target);
  const attributes = project.pbxProjectSection()[project.getFirstProject().uuid].attributes;
  attributes.TargetAttributes = { ...attributes.TargetAttributes, [uuid]: { LastSwiftMigration: 1250 } };

  const objects = project.hash.project.objects;
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};
  const app = project.getFirstTarget();
  project.addTargetDependency(app.uuid, [uuid]);

  project.addBuildPhase(files.swift, 'PBXSourcesBuildPhase', 'Sources', uuid, 'app_extension', '""');
  // Embed the extension in the app.
  project.addBuildPhase([], 'PBXCopyFilesBuildPhase', GROUP, app.uuid, 'app_extension', '""');
  project.buildPhaseObject('PBXCopyFilesBuildPhase', GROUP, product.target).files.push({
    value: product.uuid, comment: `${product.basename} in ${product.group}`,
  });
  project.addToPbxBuildFileSection(product);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', uuid, 'app_extension', '""');
  project.addBuildPhase(files.fonts, 'PBXResourcesBuildPhase', 'Resources', uuid, 'app_extension', '""');

  const { uuid: group } = project.addPbxGroup([...files.swift, ...files.fonts, ...files.other, `${TARGET}.entitlements`], TARGET, TARGET);
  const groups = objects.PBXGroup;
  for (const key of Object.keys(groups)) {
    if (typeof groups[key] === 'object' && groups[key].name === undefined && groups[key].path === undefined) project.addToPbxGroup(group, key);
  }

  // The intents in the app's own Sources, sharing the widget's file.
  const appSources = app.firstTarget.buildPhases.find(phase => phase.comment === 'Sources');
  if (!appSources) throw new Error('The app target has no Sources phase; inspect the Expo template.');
  for (const name of APP_SWIFT) {
    const ref = Object.keys(objects.PBXFileReference).find(key => !key.endsWith('_comment') && unquote(objects.PBXFileReference[key].path) === name);
    if (!ref) throw new Error(`${name} has no file reference.`);
    const build = project.generateUuid();
    objects.PBXBuildFile[build] = { isa: 'PBXBuildFile', fileRef: ref, fileRef_comment: name };
    objects.PBXBuildFile[`${build}_comment`] = `${name} in Sources`;
    objects.PBXSourcesBuildPhase[appSources.value].files.push({ value: build, comment: `${name} in Sources` });
  }
}

/** EAS signs every extension it is told about. */
function withExtensionConfig(config, bundleIdentifier, group) {
  const ios = config.extra?.eas?.build?.experimental?.ios ?? {};
  const others = (ios.appExtensions ?? []).filter(e => e.targetName !== TARGET);
  config.extra = {
    ...config.extra,
    eas: {
      ...config.extra?.eas,
      build: {
        ...config.extra?.eas?.build,
        experimental: {
          ...config.extra?.eas?.build?.experimental,
          ios: { ...ios, appExtensions: [...others, { targetName: TARGET, bundleIdentifier, entitlements: { [APP_GROUPS]: [group] } }] },
        },
      },
    },
  };
  return config;
}

module.exports = function withWorkoutLiveActivity(config) {
  const bundleIdentifier = `${config.ios?.bundleIdentifier}.${TARGET}`, group = appGroup(config.ios?.bundleIdentifier);
  config = withExtensionConfig(config, bundleIdentifier, group);
  // The share menu's extension (expo-sharing) uses the same group: it is listed once.
  config = withEntitlementsPlist(config, config => {
    config.modResults[APP_GROUPS] = [...new Set([...(config.modResults[APP_GROUPS] ?? []), group])];
    return config;
  });
  config = withInfoPlist(config, config => {
    config.modResults.NSSupportsLiveActivities = true;
    config.modResults.NSSupportsLiveActivitiesFrequentUpdates = false;
    return config;
  });
  return withXcodeProject(config, config => {
    const project = config.modResults;
    const files = writeFiles(path.join(config.modRequest.platformProjectRoot, TARGET), group);
    if (!targetExists(project)) {
      addTarget(project, { bundleIdentifier, version: config.version, buildNumber: config.ios?.buildNumber || '1', files });
    }
    return config;
  });
};
module.exports.TARGET = TARGET;
module.exports.appGroup = appGroup;
module.exports.SWIFT = SWIFT;
module.exports.FONTS = FONTS;
