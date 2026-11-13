import { describe, it, expect } from 'vitest';
import { actionKind, allows, appOfAction } from '../../src/lib/app-access.ts';

describe('what an action in a connected app does', () => {
  it('is read, write, send or delete, from its name', () => {
    expect(actionKind('GMAIL_FETCH_EMAILS', 'gmail')).toBe('read');
    expect(actionKind('GMAIL_LIST_SEND_AS', 'gmail')).toBe('read'); // lists the send-as addresses; sends nothing
    expect(actionKind('GOOGLECALENDAR_EVENTS_LIST', 'googlecalendar')).toBe('read');
    expect(actionKind('GMAIL_CREATE_EMAIL_DRAFT', 'gmail')).toBe('write');
    expect(actionKind('NOTION_UPDATE_PAGE', 'notion')).toBe('write');
    expect(actionKind('GMAIL_SEND_EMAIL', 'gmail')).toBe('send');
    expect(actionKind('GMAIL_REPLY_TO_THREAD', 'gmail')).toBe('send');
    expect(actionKind('SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL', 'slack')).toBe('send');
    expect(actionKind('GMAIL_MOVE_TO_TRASH', 'gmail')).toBe('delete');
    expect(actionKind('GMAIL_DELETE_MESSAGE', 'gmail')).toBe('delete');
    expect(actionKind('SOMEAPP_DO_THE_THING', 'someapp')).toBe('write'); // unknown is never treated as only reading
  });

  it('is allowed by the level the user chose for the app', () => {
    expect(allows('read', 'read')).toBe(true);
    expect(allows('read', 'write')).toBe(false);
    expect(allows('write', 'write')).toBe(true);
    expect(allows('write', 'send')).toBe(false);
    expect(allows('write', 'delete')).toBe(false);
    expect(allows('all', 'delete')).toBe(true);
  });

  it('belongs to the app whose name starts it', () => {
    expect(appOfAction('MICROSOFT_TEAMS_SEND_MESSAGE', ['microsoft_teams', 'gmail'])).toBe('microsoft_teams');
    expect(appOfAction('GOOGLEDOCS_CREATE_DOCUMENT', ['googledrive', 'googledocs'])).toBe('googledocs');
    expect(appOfAction('UNKNOWN_THING', ['gmail'])).toBeNull();
  });
});
