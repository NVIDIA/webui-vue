import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createStore } from 'vuex';

vi.mock('@/store/api', () => ({ default: {} }));
vi.mock('@/services/ManagerStatusService', () => ({
  startManagerStatusCheck: vi.fn(),
}));
vi.mock('@/utilities/redfishUtils', () => ({
  default: { executeAction: vi.fn() },
}));

import redfishUtils from '@/utilities/redfishUtils';
import ControlStore from '@/store/modules/Operations/ControlStore';

const RESET = {
  'ComputerSystem.Reset': {
    target: '/redfish/v1/Systems/System_0/Actions/ComputerSystem.Reset',
  },
};

const getSystemInfo = vi.fn();

function createTestStore(initialState = 'Enabled') {
  const store = createStore({
    modules: {
      controls: ControlStore,
      global: {
        namespaced: true,
        state: { system: { Status: { State: initialState } } },
        mutations: {
          setSystem: (state, system) => {
            state.system = system;
          },
        },
        actions: { getSystemInfo },
      },
    },
  });
  store.commit('controls/setSystemActions', RESET);
  return store;
}

const forceOff = (extra = {}) => ({
  actionName: 'ComputerSystem.Reset',
  parameters: { ResetType: 'ForceOff' },
  ...extra,
});

const forceRestart = (extra = {}) => ({
  actionName: 'ComputerSystem.Reset',
  parameters: { ResetType: 'ForceRestart' },
  waitForState: 'Enabled',
  ...extra,
});

const track = (promise) => {
  const result = { settled: false };
  promise.then(
    (value) => Object.assign(result, { settled: true, value }),
    (error) => Object.assign(result, { settled: true, error }),
  );
  return result;
};

describe('controls/executeSystemAction', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    redfishUtils.executeAction.mockReset().mockResolvedValue({});
    getSystemInfo.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('resolves true once the system reaches the requested state', async () => {
    const store = createTestStore();
    const result = track(
      store.dispatch(
        'controls/executeSystemAction',
        forceOff({ waitForState: 'Disabled' }),
      ),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getters['controls/isOperationInProgress']).toBe(true);

    store.commit('global/setSystem', { Status: { State: 'Disabled' } });
    await vi.advanceTimersByTimeAsync(0);

    expect(result).toEqual({ settled: true, value: true });
    expect(store.getters['controls/isOperationInProgress']).toBe(false);
  });

  it('resolves false instead of rejecting when timeoutMs passes first', async () => {
    const store = createTestStore();
    const result = track(
      store.dispatch(
        'controls/executeSystemAction',
        forceOff({ waitForState: 'Disabled', timeoutMs: 60000 }),
      ),
    );

    await vi.advanceTimersByTimeAsync(59999);
    expect(result.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(result).toEqual({ settled: true, value: false });
    expect(store.getters['controls/isOperationInProgress']).toBe(false);
  });

  it('confirms a restart once the system went down and came back', async () => {
    const store = createTestStore();
    const result = track(
      store.dispatch('controls/executeSystemAction', forceRestart()),
    );
    await vi.advanceTimersByTimeAsync(0);

    store.commit('global/setSystem', { Status: { State: 'Disabled' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(result.settled).toBe(false);

    store.commit('global/setSystem', { Status: { State: 'Enabled' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toEqual({ settled: true, value: true });
  });

  it('confirms a restart that never showed a change only at the deadline', async () => {
    const store = createTestStore();
    const result = track(
      store.dispatch(
        'controls/executeSystemAction',
        forceRestart({ timeoutMs: 60000 }),
      ),
    );
    await vi.advanceTimersByTimeAsync(0);

    store.commit('global/setSystem', { Status: { State: 'Enabled' } });
    await vi.advanceTimersByTimeAsync(59999);
    expect(result.settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(result).toEqual({ settled: true, value: true });
  });

  it('resolves false at the deadline when a restart leaves the system down', async () => {
    const store = createTestStore();
    const result = track(
      store.dispatch(
        'controls/executeSystemAction',
        forceRestart({ timeoutMs: 60000 }),
      ),
    );
    await vi.advanceTimersByTimeAsync(0);

    store.commit('global/setSystem', { Status: { State: 'Disabled' } });
    await vi.advanceTimersByTimeAsync(60000);

    expect(result).toEqual({ settled: true, value: false });
  });

  it('resolves false at the deadline while power-off is in progress', async () => {
    const store = createTestStore();
    const result = track(
      store.dispatch(
        'controls/executeSystemAction',
        forceOff({ waitForState: 'Disabled', timeoutMs: 60000 }),
      ),
    );
    await vi.advanceTimersByTimeAsync(0);

    store.commit('global/setSystem', {
      PowerState: 'PoweringOff',
      Status: { State: 'Disabled' },
    });
    await vi.advanceTimersByTimeAsync(60000);

    expect(result).toEqual({ settled: true, value: false });
  });

  it('waits 5 minutes for the state when no timeoutMs is given', async () => {
    const store = createTestStore();
    const result = track(
      store.dispatch(
        'controls/executeSystemAction',
        forceOff({ waitForState: 'Disabled' }),
      ),
    );

    await vi.advanceTimersByTimeAsync(299999);
    expect(result.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(result).toEqual({ settled: true, value: false });
  });

  it('resolves true without polling when no waitForState is given', async () => {
    const store = createTestStore();

    await expect(
      store.dispatch('controls/executeSystemAction', forceOff()),
    ).resolves.toBe(true);
    expect(getSystemInfo).not.toHaveBeenCalled();
    expect(store.getters['controls/isOperationInProgress']).toBe(false);
  });

  it('rejects when the reset request fails', async () => {
    const store = createTestStore();
    redfishUtils.executeAction.mockRejectedValue(new Error('503'));

    await expect(
      store.dispatch(
        'controls/executeSystemAction',
        forceOff({ waitForState: 'Disabled' }),
      ),
    ).rejects.toThrow('503');
    expect(getSystemInfo).not.toHaveBeenCalled();
    expect(store.getters['controls/isOperationInProgress']).toBe(false);
  });

  it('rejects an action the system does not advertise', async () => {
    const store = createTestStore();

    await expect(
      store.dispatch('controls/executeSystemAction', {
        actionName: 'ComputerSystem.Unknown',
        parameters: {},
      }),
    ).rejects.toThrow();
    expect(redfishUtils.executeAction).not.toHaveBeenCalled();
  });
});
