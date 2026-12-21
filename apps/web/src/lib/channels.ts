import { call } from './api';
import type { Group } from './community';

/**
 * Channels (PK's list, 19 Dec 2026; first part agreed 21 Dec): a member's own broadcast page.
 * On the server a channel is a group of kind 'channel': public, only the owner posts, people follow it.
 * Its posts come from getGroupPosts, and follows use follow('group', id).
 */
export type ChannelList = { mine: Group | null; items: Group[] };
export const CHANNEL_NAME_MAX = 60;
export const CHANNEL_ABOUT_MAX = 300;
export const getChannels = (q?: string) => call<ChannelList>('GET', q ? `/api/channels?q=${encodeURIComponent(q)}` : '/api/channels');
export const createChannel = (input: { name: string; description?: string }) => call<Group>('POST', '/api/channels', input);
export const channelHref = (id: string) => `/channels/${encodeURIComponent(id)}`;
