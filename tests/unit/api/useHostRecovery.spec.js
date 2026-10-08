import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, nextTick, ref } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';

const SYSTEM = '/redfish/v1/Systems/System_0';
const STATUS_URI = `${SYSTEM}/Oem/Nvidia/HostRecovery`;

const status = (overrides = {}) => ({
  HostRecoveryAvailable: true,
  RecoveryActive: false,
  RecoveryState: 'Unknown',
  OperationState: 'Idle',
  ...overrides,
});

const server = { get: null, post: null };

vi.mock('@/api/mutator/axios-instance', () => ({
  apiInstance: vi.fn(({ url, method }) => {
    if (method === 'GET' && url === STATUS_URI) return server.get();
    if (method === 'POST') return server.post(url);
    return Promise.reject(new Error(`unexpected ${method} ${url}`));
  }),
}));

vi.mock('@/stores/global', () => ({
  useGlobalStore: () => ({ ManagedSystemURI: SYSTEM }),
}));

import { useHostRecovery } from '@/api/composables/useHostRecovery';

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await flushPromises();
    await nextTick();
  }
};

let mounted = null;

const mountHostRecovery = async () => {
  const result = {};
  const TestComponent = defineComponent({
    setup() {
      Object.assign(result, useHostRecovery(ref(true)));
      return () => null;
    },
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = mount(TestComponent, {
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  mounted = { wrapper, queryClient };
  await settle();
  return result;
};

describe('useHostRecovery', () => {
  beforeEach(() => {
    server.get = () => Promise.resolve(status());
    server.post = () => Promise.resolve({ Message: 'ok' });
  });

  // The status query polls, so a live observer would reach the next
  // case's server handlers.
  afterEach(() => {
    mounted?.wrapper.unmount();
    mounted?.queryClient.clear();
    mounted = null;
  });

  it('stays busy until the status read after an action is back', async () => {
    const hr = await mountHostRecovery();
    expect(hr.isBusy.value).toBe(false);

    const refetch = deferred();
    server.get = () => refetch.promise;
    let settled = false;
    const action = hr.enter().then((message) => {
      settled = true;
      return message;
    });
    await settle();

    expect(settled).toBe(false);
    expect(hr.isBusy.value).toBe(true);
    expect(hr.isActive.value).toBe(false);

    refetch.resolve(status({ RecoveryActive: true, RecoveryState: 'Confirmed' }));
    await expect(action).resolves.toBe('ok');
    expect(hr.isBusy.value).toBe(false);
    expect(hr.isActive.value).toBe(true);
  });

  it('stays busy until the status read after a failed action is back', async () => {
    const hr = await mountHostRecovery();
    const refetch = deferred();
    server.get = () => refetch.promise;
    server.post = () =>
      Promise.reject({ response: { data: { Message: 'host is off' } } });
    const action = hr.checkStatus().catch((error) => error.message);
    await settle();

    expect(hr.isBusy.value).toBe(true);
    refetch.resolve(status());
    await expect(action).resolves.toBe('host is off');
    expect(hr.isBusy.value).toBe(false);
  });

  it.each([
    ['Idle', false],
    ['Unknown', false],
    ['Completed', false],
    ['EnteringRecovery', true],
    ['Resetting', true],
    ['Checking', true],
    ['RestoringUsb', true],
    ['Abandoning', true],
  ])('treats OperationState %s as busy: %s', async (OperationState, busy) => {
    server.get = () => Promise.resolve(status({ OperationState }));
    const hr = await mountHostRecovery();
    expect(hr.isLoaded.value).toBe(true);
    expect(hr.isBusy.value).toBe(busy);
  });
});
