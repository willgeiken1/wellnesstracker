/* global __dirname */
const { relative, sep } = require('node:path');

// Keep annotations useful even if the full job log is too large to download.
// Never copy test titles or assertion data.
module.exports = class NativeFailureReporter {
  onTestResult(_test, result) {
    if (!result.testExecError && !(result.numFailingTests > 0)) return;
    const file = relative(__dirname, result.testFilePath).split(sep).join('/');
    const location = /^(?:server\/)?[A-Za-z0-9_-][A-Za-z0-9_.-]*\.test\.tsx?$/.test(file)
      ? ' file=native/tests/' + file
      : '';
    const message = result.testExecError ? 'Native test suite could not run.' : 'Native tests failed.';
    console.log('::error' + location + '::' + message);
  }
};
