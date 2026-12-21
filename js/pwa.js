/* 서비스 워커 등록과 "오프라인 준비 완료" 표시. 저장이 확인될 때만 표시한다. */
(function () {
  var badge = null;
  var SHOW_MS = 3000;   // 안내문이 보이는 시간

  function show() {
    badge = badge || document.getElementById('ready');
    if (badge) { badge.hidden = false; setTimeout(function () { badge.hidden = true; }, SHOW_MS); }
  }

  function verify(worker) {
    return new Promise(function (resolve) {
      var ch = new MessageChannel();
      var timer = setTimeout(function () { resolve(false); }, 5000);
      ch.port1.onmessage = function (ev) {
        clearTimeout(timer);
        resolve(!!(ev.data && ev.data.ok));
      };
      worker.postMessage({ type: 'check-cache' }, [ch.port2]);
    });
  }

  if (!('serviceWorker' in navigator) || !window.caches || !window.MessageChannel) { return; }

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function () {
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      if (!reg.active) { return false; }
      return verify(reg.active);
    }).then(function (ok) {
      if (ok) { show(); }
    }).catch(function () { /* 실패하면 표시하지 않는다 */ });
  });
})();
