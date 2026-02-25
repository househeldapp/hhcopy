/**
 * Polyfills for Array "change by copy" methods (ES2023).
 * Required because this project runs on Node 19.x which lacks these methods.
 * Metro/Expo CLI code uses toReversed(), toSorted(), toSpliced().
 * These polyfills are only needed for the dev-time Metro bundler;
 * the app itself runs in Hermes which has its own runtime.
 */

if (!Array.prototype.toReversed) {
  Array.prototype.toReversed = function () {
    return this.slice().reverse();
  };
}

if (!Array.prototype.toSorted) {
  Array.prototype.toSorted = function (compareFn) {
    return this.slice().sort(compareFn);
  };
}

if (!Array.prototype.toSpliced) {
  Array.prototype.toSpliced = function (start, deleteCount, ...items) {
    const copy = this.slice();
    copy.splice(start, deleteCount, ...items);
    return copy;
  };
}
