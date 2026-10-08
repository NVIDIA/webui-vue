/**
 * Host Recovery Composable (nvidia-igx)
 *
 * Client for the bmcweb OEM relay in front of the host recovery daemon,
 * which puts the IGX host into recovery mode (RCM) and back:
 *
 *   GET  <System>/Oem/Nvidia/HostRecovery
 *   POST <System>/Actions/Oem/NvidiaComputerSystem.EnterHostRecovery
 *   POST <System>/Actions/Oem/NvidiaComputerSystem.CheckHostRecoveryStatus
 *   POST <System>/Actions/Oem/NvidiaComputerSystem.ExitHostRecovery
 *
 * A successful GET with HostRecoveryAvailable=false means the daemon is not
 * present. A failed GET is not: Vue Query keeps the last snapshot and the
 * poll retries, so an active session does not vanish on a transient error.
 *
 * Every action re-routes the host USB to the BMC, so each one carries
 * AcknowledgeUsbDisruption=true and the caller must confirm first.
 * AbandonUnverifiedRecoverySession is not offered: Exit supersedes it by
 * bringing the host out of RCM.
 */
import { computed, ref, type Ref } from 'vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { apiInstance } from '@/api/mutator/axios-instance';
import { useGlobalStore } from '@/stores/global';

interface NvidiaHostRecovery {
  HostRecoveryAvailable?: boolean;
  RecoveryActive?: boolean;
  RecoveryState?: string;
  OperationState?: string;
}

// The action response body (NvidiaHostRecovery HostRecoveryActionResponse)
// carries the daemon's outcome on both success and failure responses.
interface HostRecoveryOutcome {
  Message?: string;
}

type HostRecoveryAction =
  | 'EnterHostRecovery'
  | 'CheckHostRecoveryStatus'
  | 'ExitHostRecovery';

const POLL_INTERVAL_MS = 8000;

// The daemon's in-progress operations. It returns to Idle when each one
// ends and rejects a request that arrives before then, so any other value,
// including the relay's Unknown, leaves the actions enabled.
const BUSY_OPERATION_STATES = new Set([
  'EnteringRecovery',
  'Resetting',
  'Checking',
  'RestoringUsb',
  'Abandoning',
]);

const outcomeMessage = (data: unknown): string =>
  (data as HostRecoveryOutcome | undefined)?.Message ?? '';

export function useHostRecovery(enabled: Ref<boolean>) {
  const globalStore = useGlobalStore();
  const queryClient = useQueryClient();

  const StatusURI = computed(() =>
    globalStore.ManagedSystemURI
      ? `${globalStore.ManagedSystemURI}/Oem/Nvidia/HostRecovery`
      : null,
  );
  const queryKey = computed(
    () => ['redfish', 'NvidiaHostRecovery', StatusURI.value] as const,
  );

  const StatusQuery = useQuery({
    queryKey,
    queryFn: () =>
      apiInstance<NvidiaHostRecovery>({
        url: StatusURI.value!,
        method: 'GET',
      }),
    enabled: computed(() => enabled.value && !!StatusURI.value),
    refetchInterval: POLL_INTERVAL_MS,
    retry: false,
  });

  const Status = computed(() => StatusQuery.data.value ?? null);
  const isAvailable = computed(() => Status.value?.HostRecoveryAvailable === true);
  const isActive = computed(() => Status.value?.RecoveryActive === true);
  const recoveryState = computed(() => Status.value?.RecoveryState ?? 'Unknown');
  const isActionPending = ref(false);
  const isBusy = computed(
    () =>
      isActionPending.value ||
      BUSY_OPERATION_STATES.has(Status.value?.OperationState ?? ''),
  );

  // Resolves with the daemon's message, or '' when there is none. Rejects
  // with an Error carrying the daemon's message, or '' when there is none.
  async function runAction(
    action: HostRecoveryAction,
    data: Record<string, unknown>,
  ): Promise<string> {
    isActionPending.value = true;
    try {
      const response = await apiInstance<HostRecoveryOutcome>({
        url: `${globalStore.ManagedSystemURI}/Actions/Oem/NvidiaComputerSystem.${action}`,
        method: 'POST',
        data: { ...data, AcknowledgeUsbDisruption: true },
      });
      return outcomeMessage(response);
    } catch (error) {
      console.error(`[HostRecovery] ${action} failed:`, error);
      throw new Error(
        outcomeMessage(
          (error as { response?: { data?: unknown } })?.response?.data,
        ),
      );
    } finally {
      // Stay pending until the status read that follows the action is back;
      // the previous snapshot would re-enable an action that just ran.
      await queryClient.invalidateQueries({ queryKey: queryKey.value });
      isActionPending.value = false;
    }
  }

  return {
    isLoaded: computed(() => Status.value !== null),
    isAvailable,
    isActive,
    isBusy,
    recoveryState,
    enter: () => runAction('EnterHostRecovery', { VerifyAfterEnter: true }),
    checkStatus: () => runAction('CheckHostRecoveryStatus', {}),
    exit: () =>
      runAction('ExitHostRecovery', { Reason: 'Exited by operator from WebUI' }),
  };
}
