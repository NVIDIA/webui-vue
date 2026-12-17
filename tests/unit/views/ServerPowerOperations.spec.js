import { describe, expect, it, vi } from 'vitest';
import ServerPowerOperations from '@/views/Operations/ServerPowerOperations/ServerPowerOperations.vue';
import {
  powerOperationFailureMessage,
  powerOperationTimeoutMs,
} from '@/views/Operations/ServerPowerOperations/powerOperationFeedback';

const UNCONFIRMED = 'pageServerPowerOperations.toast.errorRequestFailed';
const TIMEOUT = 'pageServerPowerOperations.toast.timeoutConfirmingState';

function pageVm(overrides = {}) {
  const vm = {
    isBluefield: false,
    isIgx: false,
    selectedResetType: 'ForceOff',
    $t: (key) => key,
    warningToast: vi.fn(),
    errorToast: vi.fn(),
    $store: { dispatch: vi.fn(() => Promise.resolve(true)) },
    $bvModal: { msgBoxConfirm: vi.fn(() => Promise.resolve(true)) },
    ...overrides,
  };
  vm.resetTypeInfo = ServerPowerOperations.computed.resetTypeInfo.call(vm);
  return vm;
}

async function confirmReset(vm) {
  ServerPowerOperations.methods.executeReset.call(vm);
  await vm.$bvModal.msgBoxConfirm.mock.results[0].value;
  await Promise.resolve();
  await vm.$store.dispatch.mock.results[0].value.catch(() => {});
  await Promise.resolve();
}

describe('power operation feedback', () => {
  it('uses a 1 minute deadline for IGX ForceOff only', () => {
    expect(powerOperationTimeoutMs(true, 'ForceOff')).toBe(60000);
    expect(powerOperationTimeoutMs(true, 'ForceRestart')).toBeUndefined();
    expect(powerOperationTimeoutMs(false, 'ForceOff')).toBeUndefined();
  });

  it('uses the Redfish message when the BMC answers', () => {
    const error = {
      message: 'Request failed with status code 400',
      response: {
        status: 400,
        data: {
          error: {
            message: 'A general error has occurred.',
            '@Message.ExtendedInfo': [
              {
                Message:
                  'The property ResetType is not in the list of valid values.',
              },
            ],
          },
        },
      },
    };
    expect(powerOperationFailureMessage(error, UNCONFIRMED)).toBe(
      'The property ResetType is not in the list of valid values.',
    );
  });

  it('uses the Redfish error message when ExtendedInfo has none', () => {
    const error = {
      message: 'Request failed with status code 403',
      response: { data: { error: { message: 'Insufficient privilege' } } },
    };
    expect(powerOperationFailureMessage(error, UNCONFIRMED)).toBe(
      'Insufficient privilege',
    );
  });

  it('uses the client message when the request was never sent', () => {
    expect(
      powerOperationFailureMessage(new Error('Action not allowed'), UNCONFIRMED),
    ).toBe('Action not allowed');
  });

  it('keeps the unconfirmed text when the response is lost', () => {
    const error = Object.assign(new Error('Network Error'), { request: {} });
    expect(powerOperationFailureMessage(error, UNCONFIRMED)).toBe(UNCONFIRMED);
  });
});

describe('ServerPowerOperations executeReset', () => {
  it('warns when IGX ForceOff is not confirmed within 1 minute', async () => {
    const vm = pageVm({
      isIgx: true,
      selectedResetType: 'ForceOff',
      $store: { dispatch: vi.fn(() => Promise.resolve(false)) },
    });

    await confirmReset(vm);

    expect(vm.$store.dispatch).toHaveBeenCalledWith(
      'controls/executeSystemAction',
      {
        actionName: 'ComputerSystem.Reset',
        parameters: { ResetType: 'ForceOff' },
        waitForState: 'Disabled',
        timeoutMs: 60000,
      },
    );
    expect(vm.warningToast).toHaveBeenCalledWith(TIMEOUT);
    expect(vm.errorToast).not.toHaveBeenCalled();
  });

  it('shows no toast when the power state is confirmed', async () => {
    const vm = pageVm({ isIgx: true, selectedResetType: 'ForceOff' });

    await confirmReset(vm);

    expect(vm.warningToast).not.toHaveBeenCalled();
    expect(vm.errorToast).not.toHaveBeenCalled();
  });

  it('shows the server message when the reset request is rejected', async () => {
    const error = {
      message: 'Request failed with status code 400',
      response: {
        data: {
          error: {
            '@Message.ExtendedInfo': [{ Message: 'ResetType is invalid.' }],
          },
        },
      },
    };
    const vm = pageVm({
      isIgx: true,
      $store: { dispatch: vi.fn(() => Promise.reject(error)) },
    });

    await confirmReset(vm);

    expect(vm.errorToast).toHaveBeenCalledWith('ResetType is invalid.');
    expect(vm.warningToast).not.toHaveBeenCalled();
  });

  it('shows the unconfirmed text when the reset response is lost', async () => {
    const error = Object.assign(new Error('Network Error'), { request: {} });
    const vm = pageVm({
      $store: { dispatch: vi.fn(() => Promise.reject(error)) },
    });

    await confirmReset(vm);

    expect(vm.errorToast).toHaveBeenCalledWith(UNCONFIRMED);
    expect(vm.warningToast).not.toHaveBeenCalled();
  });

  it('leaves the deadline at 5 minutes for a non-IGX ForceOff', async () => {
    const vm = pageVm({ isIgx: false, selectedResetType: 'ForceOff' });

    await confirmReset(vm);

    const payload = vm.$store.dispatch.mock.calls[0][1];
    expect(payload.waitForState).toBe('Disabled');
    expect(payload.timeoutMs).toBeUndefined();
  });
});
