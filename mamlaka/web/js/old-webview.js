// Only very old web views run this file. They cannot run the app, so say what to do.
document.addEventListener('DOMContentLoaded', function () {
  document.getElementById('help').innerHTML = 'The web view of this computer is too old for Mamlaka. On Windows, install the Microsoft Edge WebView2 Runtime. On other systems, update the system.';
});
