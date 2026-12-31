const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const xcode = require('xcode');
const { parse } = require('xcode/lib/parser/pbxproj');

const plugin = require('./withWorkoutLiveActivity');
const { TARGET, SWIFT, FONTS } = plugin;

// The parts of Expo's bare template the plugin touches: the app target with its Sources, the main and Products groups.
const TEMPLATE = `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 54;
	objects = {

/* Begin PBXBuildFile section */
		13B07FBC1A68108700A75B9A /* AppDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = 13B07FB01A68108700A75B9A /* AppDelegate.swift */; };
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
		13B07F961A680F5B00A75B9A /* InsightDaily.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = InsightDaily.app; sourceTree = BUILT_PRODUCTS_DIR; };
		13B07FB01A68108700A75B9A /* AppDelegate.swift */ = {isa = PBXFileReference; name = AppDelegate.swift; path = InsightDaily/AppDelegate.swift; sourceTree = "<group>"; };
/* End PBXFileReference section */

/* Begin PBXGroup section */
		13B07FAE1A68108700A75B9A /* InsightDaily */ = {
			isa = PBXGroup;
			children = (
				13B07FB01A68108700A75B9A /* AppDelegate.swift */,
			);
			name = InsightDaily;
			sourceTree = "<group>";
		};
		83CBB9F61A601CBA00E9B192 = {
			isa = PBXGroup;
			children = (
				13B07FAE1A68108700A75B9A /* InsightDaily */,
				83CBBA001A601CBA00E9B192 /* Products */,
			);
			indentWidth = 2;
			sourceTree = "<group>";
			tabWidth = 2;
		};
		83CBBA001A601CBA00E9B192 /* Products */ = {
			isa = PBXGroup;
			children = (
				13B07F961A680F5B00A75B9A /* InsightDaily.app */,
			);
			name = Products;
			sourceTree = "<group>";
		};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		13B07F861A680F5B00A75B9A /* InsightDaily */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = 13B07F931A680F5B00A75B9A /* Build configuration list for PBXNativeTarget "InsightDaily" */;
			buildPhases = (
				13B07F871A680F5B00A75B9A /* Sources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			name = InsightDaily;
			productName = InsightDaily;
			productReference = 13B07F961A680F5B00A75B9A /* InsightDaily.app */;
			productType = "com.apple.product-type.application";
		};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		83CBB9F71A601CBA00E9B192 /* Project object */ = {
			isa = PBXProject;
			attributes = {
				LastUpgradeCheck = 1130;
				TargetAttributes = {
					13B07F861A680F5B00A75B9A = {
						LastSwiftMigration = 1250;
					};
				};
			};
			buildConfigurationList = 83CBB9FA1A601CBA00E9B192 /* Build configuration list for PBXProject "InsightDaily" */;
			compatibilityVersion = "Xcode 12.0";
			developmentRegion = en;
			hasScannedForEncodings = 0;
			knownRegions = (
				en,
				Base,
			);
			mainGroup = 83CBB9F61A601CBA00E9B192;
			productRefGroup = 83CBBA001A601CBA00E9B192 /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				13B07F861A680F5B00A75B9A /* InsightDaily */,
			);
		};
/* End PBXProject section */

/* Begin PBXSourcesBuildPhase section */
		13B07F871A680F5B00A75B9A /* Sources */ = {
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				13B07FBC1A68108700A75B9A /* AppDelegate.swift in Sources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		13B07F941A680F5B00A75B9A /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				PRODUCT_NAME = InsightDaily;
			};
			name = Debug;
		};
		13B07F951A680F5B00A75B9A /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				PRODUCT_NAME = InsightDaily;
			};
			name = Release;
		};
		83CBBA201A601CBA00E9B192 /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
			};
			name = Debug;
		};
		83CBBA211A601CBA00E9B192 /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
			};
			name = Release;
		};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		13B07F931A680F5B00A75B9A /* Build configuration list for PBXNativeTarget "InsightDaily" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				13B07F941A680F5B00A75B9A /* Debug */,
				13B07F951A680F5B00A75B9A /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
		83CBB9FA1A601CBA00E9B192 /* Build configuration list for PBXProject "InsightDaily" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				83CBBA201A601CBA00E9B192 /* Debug */,
				83CBBA211A601CBA00E9B192 /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
/* End XCConfigurationList section */
	};
	rootObject = 83CBB9F71A601CBA00E9B192 /* Project object */;
}
`;

const BASE = { name: 'Insight Daily', slug: 'insight-daily', version: '1.0.0', ios: { bundleIdentifier: 'com.example.insight', buildNumber: '7' } };
const unquote = value => (typeof value === 'string' ? value.replace(/^"(.*)"$/, '$1') : value);

/** Runs the plugin's Xcode step the given number of times, as repeated non-clean prebuilds do. */
async function prebuild(times = 1) {
  const root = mkdtempSync(path.join(tmpdir(), 'insight-live-activity-'));
  const project = xcode.project(path.join(root, 'project.pbxproj'));
  project.hash = parse(TEMPLATE);
  let config;
  for (let i = 0; i < times; i++) {
    config = plugin(structuredClone(BASE));
    await config.mods.ios.xcodeproj({ ...config, modResults: project, modRequest: { projectName: 'InsightDaily', platformProjectRoot: root } });
  }
  return { root, project, config, objects: parse(project.writeSync()).project.objects };
}

const targetNamed = (objects, name) => Object.entries(objects.PBXNativeTarget).find(([key, t]) => !key.endsWith('_comment') && unquote(t.name) === name);
const phaseFiles = (objects, target, isa) => {
  const phase = target.buildPhases.map(p => objects[isa]?.[p.value]).find(Boolean);
  return phase ? phase.files.map(f => f.comment.replace(/ in .*$/, '')) : null;
};

test('adds the LiveActivity widget extension, embedded in the app', async () => {
  const { root, objects } = await prebuild();
  try {
    const [id, target] = targetNamed(objects, TARGET);
    assert.equal(unquote(target.productType), 'com.apple.product-type.app-extension');
    assert.deepEqual(phaseFiles(objects, target, 'PBXSourcesBuildPhase').sort(), SWIFT.map(f => path.basename(f)).sort());
    assert.deepEqual(phaseFiles(objects, target, 'PBXResourcesBuildPhase').sort(), FONTS.map(f => f.file).sort());
    const [, app] = targetNamed(objects, 'InsightDaily');
    assert.deepEqual(phaseFiles(objects, app, 'PBXCopyFilesBuildPhase'), [`${TARGET}.appex`]);
    assert.deepEqual(phaseFiles(objects, app, 'PBXSourcesBuildPhase'), ['AppDelegate.swift', 'WorkoutIntents.swift'],
      'the button intents run in the app, so the app compiles them too');
    assert.ok(app.dependencies.length === 1, 'the app depends on the extension');
    const settings = Object.values(objects.XCBuildConfiguration).filter(c => typeof c === 'object' && unquote(c.buildSettings.PRODUCT_BUNDLE_IDENTIFIER) === 'com.example.insight.LiveActivity');
    assert.equal(settings.length, 2);
    for (const c of settings) {
      assert.equal(unquote(c.buildSettings.IPHONEOS_DEPLOYMENT_TARGET), '17.0');
      assert.equal(unquote(c.buildSettings.CURRENT_PROJECT_VERSION), '7');
    }
    assert.ok(objects.PBXProject[Object.keys(objects.PBXProject).find(k => !k.endsWith('_comment'))].targets.some(t => t.value === id));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('writes the Swift files, the fonts and an Info.plist that registers them', async () => {
  const { root } = await prebuild();
  try {
    const dir = path.join(root, TARGET);
    for (const file of [...SWIFT.map(f => path.basename(f)), ...FONTS.map(f => f.file), 'Info.plist', `${TARGET}.entitlements`]) {
      assert.ok(existsSync(path.join(dir, file)), file);
    }
    const info = readFileSync(path.join(dir, 'Info.plist'), 'utf8');
    assert.match(info, /com\.apple\.widgetkit-extension/);
    for (const font of FONTS) assert.match(info, new RegExp(`<string>${font.file}</string>`));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the app and the widgets share one App Group, listed once beside what the app already has', async () => {
  const { root, config } = await prebuild();
  try {
    const group = 'group.com.example.insight';
    assert.match(readFileSync(path.join(root, TARGET, `${TARGET}.entitlements`), 'utf8'), new RegExp(`application-groups</key>\\s*<array>\\s*<string>${group}</string>\\s*</array>`));
    for (const before of [undefined, [group], ['group.other']]) {
      const modResults = { 'com.apple.developer.healthkit': true, ...(before ? { 'com.apple.security.application-groups': before } : {}) };
      const out = await config.mods.ios.entitlements({ ...config, modResults, modRequest: { projectName: 'InsightDaily' } });
      assert.deepEqual(out.modResults['com.apple.security.application-groups'], [...new Set([...(before ?? []), group])]);
      assert.equal(out.modResults['com.apple.developer.healthkit'], true);
    }
    const app = JSON.parse(readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8')).expo;
    const sharing = app.plugins.find(p => Array.isArray(p) && p[0] === 'expo-sharing')[1];
    assert.equal(sharing.ios.appGroupId, plugin.appGroup(app.ios.bundleIdentifier), 'the share menu and the widgets use the same group');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a second prebuild changes nothing', async () => {
  const once = await prebuild(1), twice = await prebuild(2);
  try {
    assert.equal(Object.keys(twice.objects.PBXNativeTarget).filter(k => !k.endsWith('_comment')).length, 2);
    assert.equal(Object.keys(twice.objects.PBXBuildFile).length, Object.keys(once.objects.PBXBuildFile).length);
  } finally {
    rmSync(once.root, { recursive: true, force: true });
    rmSync(twice.root, { recursive: true, force: true });
  }
});

test('tells EAS to sign the extension, and turns Live Activities on', async () => {
  const config = plugin(structuredClone({ ...BASE, extra: { eas: { projectId: 'p', build: { experimental: { ios: { appExtensions: [{ targetName: TARGET, bundleIdentifier: 'old' }] } } } } } }));
  assert.equal(config.extra.eas.projectId, 'p');
  assert.deepEqual(config.extra.eas.build.experimental.ios.appExtensions, [{ targetName: TARGET, bundleIdentifier: 'com.example.insight.LiveActivity', entitlements: { 'com.apple.security.application-groups': ['group.com.example.insight'] } }]);
  const plist = await config.mods.ios.infoPlist({ ...config, modResults: {}, modRequest: { projectName: 'InsightDaily' } });
  assert.equal(plist.modResults.NSSupportsLiveActivities, true);
  assert.equal(plist.modResults.NSSupportsLiveActivitiesFrequentUpdates, false);
});

test('the free iPhone build leaves it out', () => {
  const source = readFileSync(path.join(__dirname, '..', 'app.config.js'), 'utf8');
  const app = JSON.parse(readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));
  assert.ok(app.expo.plugins.includes('./plugins/withWorkoutLiveActivity'));
  const safe = source.slice(source.indexOf('const safePlugins'), source.indexOf(']);'));
  assert.ok(safe.includes('expo-router') && !safe.includes('withWorkoutLiveActivity'), 'the phone-only safe list must not carry the widget');
});
