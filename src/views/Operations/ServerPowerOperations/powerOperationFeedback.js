/** IGX reports Disabled once the host rails drop, so ForceOff waits 1 minute. */
export const IGX_FORCE_OFF_TIMEOUT_MS = 60000;

export function powerOperationTimeoutMs(isIgx, resetType) {
  if (isIgx && resetType === 'ForceOff') {
    return IGX_FORCE_OFF_TIMEOUT_MS;
  }
  return undefined;
}

function redfishMessages(error) {
  const info = error?.response?.data?.error;
  const extended = info?.['@Message.ExtendedInfo'];
  if (Array.isArray(extended)) {
    const messages = extended
      .map((item) =>
        typeof item?.Message === 'string' ? item.Message.trim() : '',
      )
      .filter(Boolean);
    if (messages.length) return messages.join(' ');
  }
  if (typeof info?.message === 'string' && info.message.trim()) {
    return info.message.trim();
  }
  return '';
}

/**
 * A BMC response, or a failure before the request was sent, keeps its
 * message. A request that never receives a response stays unconfirmed,
 * so a lost reply does not invite an immediate retry.
 */
export function powerOperationFailureMessage(error, unconfirmedMessage) {
  const serverMessage = redfishMessages(error);
  if (serverMessage) return serverMessage;
  if (error?.response || (error && !error.request && error.message)) {
    return error.message;
  }
  return unconfirmedMessage;
}
