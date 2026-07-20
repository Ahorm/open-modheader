// ModHeader background service worker: event-driven coordinator (spec §11.5).
// No critical state lives in globals; everything reconstructs from storage.
import { chromeAreaStore } from '@storage/local-store';
import { createRepository } from '@storage/repository';
import { createPermissionService } from '@permissions/permission-service';
import { createDnrService } from './dnr-service';
import type { BackgroundContext } from './context';
import { routeMessage } from './message-router';
import {
  initializeBrowserSession,
  onInstalled,
  onStartup,
  onTabRemoved,
  refreshBadge,
} from './lifecycle';

const ctx: BackgroundContext = {
  repository: createRepository(
    chromeAreaStore(chrome.storage.local),
    chromeAreaStore(chrome.storage.session),
  ),
  permissions: createPermissionService(),
  dnr: createDnrService(),
};

const sessionInitialized = initializeBrowserSession(ctx);

chrome.runtime.onInstalled.addListener((details) => {
  void sessionInitialized.then(() => onInstalled(ctx, details));
});

chrome.runtime.onStartup.addListener(() => {
  void sessionInitialized.then(() => onStartup(ctx));
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  void sessionInitialized.then(() => routeMessage(ctx, message)).then(sendResponse);
  return true; // async response
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void sessionInitialized.then(() => onTabRemoved(ctx, tabId));
});

chrome.tabs.onActivated.addListener(() => {
  void sessionInitialized.then(() => refreshBadge(ctx));
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    void sessionInitialized.then(() => refreshBadge(ctx));
  }
});

chrome.permissions.onAdded.addListener(() => {
  void sessionInitialized.then(() => routeMessage(ctx, {
    version: 1,
    requestId: 'internal-permission-added',
    type: 'RULES_RECOMPILE',
    payload: {},
  }));
});

chrome.permissions.onRemoved.addListener(() => {
  void sessionInitialized.then(() => routeMessage(ctx, {
    version: 1,
    requestId: 'internal-permission-removed',
    type: 'RULES_RECOMPILE',
    payload: {},
  }));
});
