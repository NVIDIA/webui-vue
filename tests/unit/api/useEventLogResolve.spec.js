import { describe, expect, it, vi, beforeEach } from 'vitest';
import { defineComponent, h } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import { VueQueryPlugin, QueryClient } from '@tanstack/vue-query';
import { createPinia } from 'pinia';

const apiInstance = vi.fn().mockResolvedValue({});

vi.mock('@/api/mutator/axios-instance', () => ({
  apiInstance: (...args) => apiInstance(...args),
}));

import { useEventLog } from '@/api/composables/useEventLog';

const entryUri =
  '/redfish/v1/Systems/System_0/LogServices/EventLog/Entries/22';

const Harness = defineComponent({
  setup() {
    const eventLog = useEventLog({ enableSSE: false });
    return { eventLog };
  },
  render() {
    return h('div');
  },
});

function mountHarness() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return mount(Harness, {
    global: {
      plugins: [createPinia(), [VueQueryPlugin, { queryClient }]],
    },
  });
}

describe('useEventLog resolveLogs', () => {
  beforeEach(() => {
    apiInstance.mockClear();
    apiInstance.mockResolvedValue({});
  });

  it('patches a BTable row whose @odata.id was nested', async () => {
    const wrapper = mountHarness();
    await wrapper.vm.eventLog.resolveLogs([
      { '@odata': { id: entryUri }, Resolved: false },
    ]);
    await flushPromises();
    const patches = apiInstance.mock.calls.filter(
      (call) => call[0]?.method === 'PATCH',
    );
    expect(patches).toEqual([
      [{ url: entryUri, method: 'PATCH', data: { Resolved: true } }],
    ]);
  });

  it('unresolves a nested BTable row', async () => {
    const wrapper = mountHarness();
    await wrapper.vm.eventLog.unresolveLogs([
      { '@odata': { id: entryUri }, Resolved: true },
    ]);
    await flushPromises();
    const patches = apiInstance.mock.calls.filter(
      (call) => call[0]?.method === 'PATCH',
    );
    expect(patches).toEqual([
      [{ url: entryUri, method: 'PATCH', data: { Resolved: false } }],
    ]);
  });

  it('does not PATCH when the row has no entry URI', async () => {
    const wrapper = mountHarness();
    const messages = await wrapper.vm.eventLog.resolveLogs([{}]);
    const patches = apiInstance.mock.calls.filter(
      (call) => call[0]?.method === 'PATCH',
    );
    expect(patches).toEqual([]);
    expect(messages).toEqual([expect.objectContaining({ type: 'error' })]);
  });
});
