
(function() {
  const vscode = acquireVsCodeApi();
  const urlInput = document.getElementById('urlInput');
  const loadBtn = document.getElementById('loadBtn');
  const screenshotBtn = document.getElementById('screenshotBtn');
  const captureBtn = document.getElementById('captureBtn');
  const sendToChatBtn = document.getElementById('sendToChatBtn');
  const clearBtn = document.getElementById('clearBtn');
  const elementsList = document.getElementById('elementsList');
  const emptyState = document.getElementById('emptyState');
  const captureHint = document.getElementById('captureHint');
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  let capturedElements = [];
  let captureActive = false;

  function updateUI() {
const hasElements = capturedElements.length > 0;
sendToChatBtn.disabled = !hasElements;
clearBtn.disabled = !hasElements;
if (hasElements) emptyState.style.display = 'none';
else emptyState.style.display = '';
  }

  function renderElements() {
const cards = elementsList.querySelectorAll('.element-card');
cards.forEach(c => c.remove());
capturedElements.forEach((el, idx) => {
  const card = document.createElement('div');
  card.className = 'element-card';
  let classesHtml = (el.classes || []).slice(0, 3).map(c => '<span>.' + c + '</span>').join('');
  let textPreview = el.text ? '<div class="text-preview">' + el.text.substring(0, 100) + '</div>' : '';
  let mediaBadge = '';
  if (el.images && el.images.length > 0) {
    const types = {};
    el.images.forEach(img => {
      const t = img.type || 'image';
      types[t] = (types[t] || 0) + 1;
    });
    const parts = Object.entries(types).map(([t, c]) => c + ' ' + t.replace('-', ' '));
    mediaBadge = '<div class="media-badge"><i class="fas fa-image"></i> ' + parts.join(', ') + '</div>';
  }
  card.innerHTML = '<button class="remove-btn" data-idx="' + idx + '"><i class="fas fa-times"></i></button>' +
    '<div class="tag">&lt;' + el.tag + (el.id ? '#' + el.id : '') + '&gt;</div>' +
    '<div class="info">' + (el.rect.width + 'x' + el.rect.height) + ' ' + classesHtml + '</div>' +
    textPreview + mediaBadge;
  elementsList.appendChild(card);
});
elementsList.querySelectorAll('.remove-btn').forEach(btn => {
  btn.addEventListener('click', function() {
    const idx = parseInt(this.getAttribute('data-idx'));
    capturedElements.splice(idx, 1);
    renderElements();
    updateUI();
  });
});
updateUI();
  }

  loadBtn.addEventListener('click', () => {
const url = urlInput.value.trim();
if (!url) return;
statusText.textContent = 'Loading...';
captureBtn.disabled = true;
captureBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
screenshotBtn.disabled = true;
vscode.postMessage({ type: 'loadUrl', url: url });
  });

  urlInput.addEventListener('keydown', (e) => {
if (e.key === 'Enter') {
  const url = urlInput.value.trim();
  if (!url) return;
  statusText.textContent = 'Loading...';
  captureBtn.disabled = true;
  captureBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
  screenshotBtn.disabled = true;
  vscode.postMessage({ type: 'loadUrl', url: url });
}
  });

  captureBtn.addEventListener('click', () => {
if (!captureActive) {
  vscode.postMessage({ type: 'startCapture' });
} else {
  vscode.postMessage({ type: 'stopCapture' });
}
  });

  screenshotBtn.addEventListener('click', () => {
vscode.postMessage({ type: 'takeScreenshot' });
  });

  clearBtn.addEventListener('click', () => {
capturedElements = [];
renderElements();
  });

  sendToChatBtn.addEventListener('click', () => {
if (capturedElements.length === 0) return;
// Disable button and show loading
sendToChatBtn.disabled = true;
sendToChatBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Transferring...';
statusText.textContent = 'Processing elements and transferring to chat...';
vscode.postMessage({ type: 'captureToSketch', elements: capturedElements });
  });

  window.addEventListener('message', (e) => {
const msg = e.data;
switch (msg.type) {
  case 'urlLoaded':
    statusDot.classList.add('active');
    statusText.textContent = msg.title || msg.url;
    captureBtn.disabled = false;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    screenshotBtn.disabled = false;
    break;
  case 'captureStarted':
    captureActive = true;
    captureBtn.innerHTML = '<i class="fas fa-stop"></i> Stop Capture';
    captureBtn.className = 'btn danger';
    captureHint.classList.add('active');
    statusText.textContent = 'Capture mode active - click elements to capture';
    break;
  case 'captureStopped':
    captureActive = false;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    captureHint.classList.remove('active');
    statusText.textContent = 'Capture stopped (' + capturedElements.length + ' elements)';
    break;
  case 'browserClosed':
    captureActive = false;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    captureBtn.disabled = true;
    screenshotBtn.disabled = true;
    statusDot.classList.remove('active');
    statusText.textContent = 'Browser closed. Enter a URL to reopen.';
    break;
  case 'elementCaptured':
    capturedElements.push(msg.element);
    renderElements();
    statusText.textContent = 'Captured: <' + msg.element.tag + '> (' + capturedElements.length + ' total)';
    break;
  case 'screenshot':
    const link = document.createElement('a');
    link.href = msg.image;
    link.download = 'vision_screenshot.png';
    link.click();
    statusText.textContent = 'Screenshot saved';
    break;
  case 'imagesDownloaded':
    statusText.textContent = msg.results.length + ' images downloaded to rudra-assets';
    break;
  case 'captureToSketchDone':
    sendToChatBtn.disabled = false;
    sendToChatBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Send to Chat';
    statusText.textContent = 'Elements sent to chat';
    break;
  case 'error':
    statusText.textContent = 'Error: ' + msg.error;
    statusDot.classList.remove('active');
    sendToChatBtn.disabled = false;
    sendToChatBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Send to Chat';
    captureBtn.disabled = true;
    captureBtn.innerHTML = '<i class="fas fa-crosshairs"></i> Start Capture';
    captureBtn.className = 'btn success';
    screenshotBtn.disabled = true;
    break;
}
  });
})();

