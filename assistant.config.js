/* Where the hub assistant's server is (tools/fivestar-assistant): Cloud Run on the published hub, which answers only
 * signed-in accounts with a hub role; a local preview leaves this unset and assistant.js uses 127.0.0.1:8790. Kept out of
 * hub.config.js, whose properties the chassis validator checks. */
if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  window.HUB_ASSISTANT = { endpoint: 'https://hub-assistant-112173626518.europe-west1.run.app/chat', enabled: true };
}
