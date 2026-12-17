import api from '@/store/api';
import i18n from '@/i18n';
import { startManagerStatusCheck } from '@/services/ManagerStatusService';
import redfishUtils from '@/utilities/redfishUtils';
import { describeManagerReset } from './managerResetOption';

const DEFAULT_STATE_TIMEOUT_MS = 300000; // 5 minutes

/**
 * Watch for serverStatus changes in GlobalStore module
 * to set isOperationInProgress state
 * Allows run get API from redfish function starting
 * after the interval of 5 seconds time, then repeating continuously
 * at that interval until serverStatus.State value matches passed argument
 * then Stop watching status changes and resolve Promise.
 * @param {string} serverState
 * @param {number} [waitForTimeout] - deadline in milliseconds
 * @returns {Promise<boolean>} true once the state is reached, or if it is the
 *   state at the deadline; otherwise false
 */
const checkForServerState = function (
  serverState,
  waitForTimeout = DEFAULT_STATE_TIMEOUT_MS,
) {
  let unwatch = null;
  let timer = null;
  let timeout = null;
  let hasStateChanged = false;
  const store = this;
  const initialState = store.state.global.system?.Status?.State;

  const cleanup = () => {
    if (timeout) clearTimeout(timeout);
    if (unwatch) unwatch();
    if (timer) clearInterval(timer);
  };

  const isReached = (system) =>
    system?.PowerState !== 'PoweringOff' &&
    system?.Status?.State === serverState;

  return new Promise((resolve) => {
    // At the deadline the state alone decides, because some platforms never
    // report the down state of a restart.
    timeout = setTimeout(() => {
      cleanup();
      resolve(isReached(store.state.global.system));
    }, waitForTimeout);

    unwatch = store.watch(
      (state) => state.global.system,
      (value) => {
        if (!value.Status?.State) {
          return;
        }
        if (initialState !== value.Status?.State) {
          hasStateChanged = true;
        }
        // Before the deadline a state equal to the initial one only counts
        // after a change was seen, so a restart is not done before it starts.
        if (hasStateChanged && isReached(value)) {
          cleanup();
          resolve(true);
        }
      },
    );

    timer = setInterval(() => {
      store.dispatch('global/getSystemInfo', null, { root: true });
    }, 5000);

    store.dispatch('global/getSystemInfo', null, { root: true });
  }).finally(cleanup);
};

const ControlStore = {
  namespaced: true,
  state: {
    isOperationInProgress: false,
    Managers: [],
    managersLoading: false,
    managersError: null,
    systemActions: {}, // Store all available actions with their options
    systemActionsLoading: false,
    systemActionsError: null
  },
  getters: {
    isOperationInProgress: (state) => state.isOperationInProgress,
    Managers: (state) => state.Managers,
    isManagersLoading: (state) => state.managersLoading,
    managersError: (state) => state.managersError,
    systemActions: (state) => state.systemActions,
    isSystemActionsLoading: (state) => state.systemActionsLoading,
    systemActionsError: (state) => state.systemActionsError
  },
  mutations: {
    setOperationInProgress: (state, inProgress) => {
      state.isOperationInProgress = inProgress;
    },
    setManagers: (state, Managers) => {
      state.Managers = [...Managers];
    },
    setManagersLoading: (state, isLoading) => {
      state.managersLoading = isLoading;
    },
    setManagersError: (state, error) => {
      state.managersError = error;
    },
    setSystemActions: (state, actions) => {
      state.systemActions = { ...actions };
    },
    addSystemAction: (state, { actionName, options }) => {
      state.systemActions = { 
        ...state.systemActions, 
        [actionName]: options 
      };
    },
    setSystemActionsLoading: (state, isLoading) => {
      state.systemActionsLoading = isLoading;
    },
    setSystemActionsError: (state, error) => {
      state.systemActionsError = error;
    }
  },
  actions: {
    async rebootBmc({ commit, dispatch }, payload) {
      // Extract target and parameters from payload
      const { target, parameters= { ResetType: 'GracefulRestart' } } = payload;

      return await api
        .post(target, parameters)
        // FIXME: Wait a moment for the BMC to reboot?
        .then(() => {
          setTimeout(() => {
            try {
              startManagerStatusCheck();
            } catch (error) {
              console.log(error);
            }
          }, 5000);
          return i18n.global.t('pageRebootBmc.toast.successRebootStart')
        })

        .catch((error) => {
          console.log(error);
          throw new Error(
            i18n.global.t('pageRebootBmc.toast.errorRebootStart'),
          );
        });
    },
    // Resolves true when the action was accepted and, if waitForState is
    // given, the system reached it; false when the request was accepted but
    // the state was not confirmed before timeoutMs. Rejects when the request
    // itself failed.
    async executeSystemAction(
      { state, commit },
      { actionName, parameters, waitForState, timeoutMs },
    ) {
      commit('setOperationInProgress', true);
      
      try {
        // Check if the action exists in systemActions
        if (!state.systemActions || !state.systemActions[actionName]) {
          throw new Error(i18n.global.t('global.error.paramValueNotAllowed', { param: 'action', value: actionName }));
        }

        // Execute the action - trust the provided parameters without verification
        await redfishUtils.executeAction(
          state.systemActions,
          actionName,
          parameters
        );
        if (!waitForState) return true;
        return await checkForServerState.bind(this, waitForState, timeoutMs)();
      } catch (error) {
        console.error(`Error executing action ${actionName}:`, error);
        throw error;
      } finally {
        commit('setOperationInProgress', false);
      }
    },
    async fetchSystemActions({ commit, dispatch, state }) {
      // Set loading state
      commit('setSystemActionsLoading', true);
      
      try {
        // Use global/getSystemInfo to get the system data instead of making a direct API call
        const systemResource = await dispatch('global/getSystemInfo', null, { root: true });
        
        if (!systemResource) {
          throw new Error('Failed to retrieve system information');
        }
        
        // Define custom defaults for system actions
        const customDefaults = {
          'ComputerSystem.Reset': {
            ResetType: {
              required: true,
              allowableValues: [
                'On', 
                'ForceOff', 
                'GracefulShutdown', 
                'GracefulRestart', 
                'ForceRestart', 
                'PowerCycle'
              ]
            }
          }
        };
        
        // Use redfishUtils with the system resource and custom defaults in a single call
        const actions = await redfishUtils.discoverActions(systemResource, customDefaults);
        
        // Set all system actions
        commit('setSystemActions', actions);
        
        // Clear any previous error
        commit('setSystemActionsError', null);
        
        return actions;
      } catch (error) {
        console.error('Failed to fetch system actions:', error);
        
        // Set error state
        commit('setSystemActionsError', {
          message: i18n.global.t('pageServerPowerOperations.error.failedToLoadActions'),
          details: error.message,
          timestamp: new Date()
        });
        
        throw error;
      } finally {
        commit('setSystemActionsLoading', false);
      }
    },
    async fetchManagersInfo({ commit, dispatch, state }) {
      // Set a loading state
      commit('setManagersLoading', true);
      
      try {
        // Get manager resources
        const managers = await dispatch('bmc/getBmcInfo', null, { root: true });
        
        const forceGracefulRestart =
          import.meta.env.VITE_ENV_NAME === 'nvidia-gb' ||
          import.meta.env.VITE_ENV_NAME === 'nvidia-vr';

        const managersInfo = await Promise.all(managers.map(async (manager) => {
          // Define custom defaults for manager actions
          const managerDefaults = {
            'Manager.Reset': {
              ResetType: {
                required: true,
                allowableValues: ['GracefulRestart', 'ForceRestart']
              }
            }
          };

          // No Actions means there is no Manager.Reset target to discover.
          // Skipping the call avoids a warning for managers that are not
          // reset targets.
          const managerActions = manager.Actions
            ? await redfishUtils.discoverActions(manager, managerDefaults)
            : {};

          return {
            ...manager,
            ...describeManagerReset(manager, managerActions, {
              forceGracefulRestart,
            }),
          };
        }));

        commit('setManagers', managersInfo);
        commit('setManagersError', null);
        return managersInfo;
      } catch (error) {
        console.error('Failed to fetch manager information:', error);
        
        // Set an error state that the UI can display
        commit('setManagersError', {
          message: i18n.global.t('pageRebootBmc.error.failedToLoadManagers'),
          details: error.message,
          timestamp: new Date()
        });
        
        // Use any cached data if available
        if (state.Managers.length === 0) {
          // Fallback to a minimal default state if no data exists
          const bmcPath = await dispatch('global/getBmcPath', null, { root: true });
          
          // Validate bmcPath before using it
          const fallbackTarget = bmcPath ? 
            `${bmcPath}/Actions/Manager.Reset` : 
            '/redfish/v1/Managers/default/Actions/Manager.Reset';
          
          commit('setManagers', [{
            id: 'default',
            displayName: 'BMC',
            lastRebootTime: null,
            resetOptions: {
              label: 'BMC',
              allowableValues: ['GracefulRestart'],
              target: fallbackTarget
            }
          }]);
        }
        
        // Schedule a retry
        setTimeout(() => {
          dispatch('fetchManagersInfo');
        }, 30000); // Retry after 30 seconds
        
        return state.Managers;
      } finally {
        commit('setManagersLoading', false);
      }
    },
  },
};

export default ControlStore;
