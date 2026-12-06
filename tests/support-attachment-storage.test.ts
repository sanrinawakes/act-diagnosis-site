import type { SupabaseClient } from '@supabase/supabase-js';
import type { Resend } from 'resend';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSafeAttachmentPath, parseAttachmentMarkdown } from '@/lib/attachments';
import { uploadImageAttachments } from '@/lib/server-attachments';
import { createSupportInboundDependencies } from '@/lib/server/support-inbound';
import { GET } from '@/app/api/attachments/route';

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  createServerClient: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }));
vi.mock('@/lib/supabase-server', () => ({ createServerClient: mocks.createServerClient }));
vi.mock('@/lib/server/support-email', () => ({
  buildSupportEmailIdempotencyKey: () => 'test-receipt-key',
  deliverSupportReply: async () => ({ success: true }),
}));
vi.mock('server-only', () => ({}));

const ticketId = '22dcce07-e81e-4c12-8a4a-c4385e8305de';
const uploadId = '72184d59-6610-4c8b-b84f-da050aca5400';
const ownerId = 'ee1b3c18-4f20-4b65-91c3-d83dddc1ec55';
const adminId = 'bfe4a935-bac1-4e31-bd8b-40641738f3fc';
const otherId = 'f1195aca-e7f2-4c7f-9f4d-89755b8c2c39';
const jpName = 'スクリーンショット 2026-12-06.png';
const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

const upload = vi.fn(async (path: string) => ({
  error: /[^\x20-\x7e]/.test(path) ? { message: 'Invalid key' } : null,
}));
const signedUrl = 'https://storage.example.test/signed-file';
const createSignedUrl = vi.fn(async () => ({ data: { signedUrl }, error: null }));
const db = {
  storage: {
    getBucket: vi.fn(async () => ({ error: null })),
    from: vi.fn(() => ({ upload, createSignedUrl })),
  },
  from: vi.fn((table: string) => ({
    select: () => ({
      eq: (_column: string, value: string) => ({
        maybeSingle: async () => ({
          error: null,
          data: table === 'support_tickets'
            ? (value === ticketId ? { user_id: ownerId } : null)
            : { role: value === adminId ? 'admin' : 'user' },
        }),
      }),
    }),
  })),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://database.example.test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-role-key');
  mocks.createClient.mockReturnValue(db);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('support attachment storage', () => {
  it('uploads a Japanese screenshot under an ASCII UUID key and preserves its display name', async () => {
    const [image] = await uploadImageAttachments({
      files: [new File([png], jpName, { type: 'image/png' })],
      folder: `support/${ticketId}/form`,
      supabaseUrl: 'https://database.example.test',
      serviceRoleKey: 'test-role-key',
    });

    expect(image.path).toMatch(new RegExp(`^support/${ticketId}/form/[a-f0-9-]{36}\\.png$`));
    expect(image.name).toBe('スクリーンショット_2026-12-06.png');
    expect(image.path).toBe(upload.mock.calls[0][0]);
    expect(isSafeAttachmentPath(image.path!)).toBe(true);
  });

  it('keeps the existing storage name for safe ASCII chat attachments', async () => {
    const [image] = await uploadImageAttachments({
      files: [new File([png], 'acti-e2e-white.png', { type: 'image/png' })],
      folder: `chat/${ownerId}/2026-12-06`,
      supabaseUrl: 'https://database.example.test',
      serviceRoleKey: 'test-role-key',
    });

    expect(image.path).toMatch(/\/[a-f0-9-]{36}-acti-e2e-white\.png\.png$/);
    expect(image.name).toBe('acti-e2e-white.png');
  });

  it.each([
    [jpName, 'attachment-1.png'],
    ['screenshot.png', 'attachment-1-screenshot.png'],
  ])('uses the same inbound storage key across retries for %s', async (filename, basename) => {
    const resend = {
      emails: { receiving: { attachments: { list: async () => ({
        error: null,
        data: { data: [{
          id: 'attachment-1', filename, size: png.byteLength,
          content_type: 'image/png', download_url: 'https://storage.example.test/inbound.png',
        }] },
      }) } } },
    } as unknown as Resend;
    const deps = createSupportInboundDependencies({
      adminClient: db as unknown as SupabaseClient,
      resend,
      fetchImpl: async () => new Response(png),
    });
    const args = { receivedEmailId: uploadId, ticketId };
    const [first] = await deps.loadAttachments(args);
    const [retry] = await deps.loadAttachments(args);
    expect(first.path).toBe(`support/${ticketId}/inbound/${uploadId}/${basename}`);
    expect(retry).toEqual(first);
    expect(first.name).toBe(filename.replace(' ', '_'));
  });
});

describe('support attachment viewing', () => {
  const paths = [
    `support/${ticketId}/form/${uploadId}.png`,
    `support/${ticketId}/${uploadId}-screenshot.png.png`,
  ];

  function get(path: string, userId: string | null) {
    mocks.createServerClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: userId && { id: userId } }, error: null }) },
    });
    return GET(new NextRequest(`https://acti.example.test/api/attachments?path=${encodeURIComponent(path)}`));
  }

  it('submits the real multipart form route and reads the saved screenshot as the ticket owner', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { POST } = await import('@/app/api/support/route');
    const update = vi.fn<(row: { message: string }) => { eq: () => Promise<{ error: null }> }>(
      () => ({ eq: async () => ({ error: null }) })
    );
    mocks.createClient.mockReturnValue({
      ...db,
      from: (table: string) => {
        expect(table).toBe('support_tickets');
        return {
          select: () => ({ eq: () => ({ gte: async () => ({ count: 0, error: null }) }) }),
          insert: () => ({ select: () => ({ single: async () => ({ data: { id: ticketId }, error: null }) }) }),
          update,
        };
      },
    });
    const email = 'fixture@example.test';
    mocks.createServerClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: ownerId, email } }, error: null }) },
    });
    const body = new FormData();
    body.set('name', 'テスト利用者');
    body.set('email', email);
    body.set('subject', 'スクリーンショット');
    body.set('message', 'お問い合わせ内容');
    body.set('attachments', new File([png], jpName, { type: 'image/png' }));
    const result = await POST(new NextRequest('https://acti.example.test/api/support', {
      method: 'POST', headers: { origin: 'https://acti.example.test' }, body,
    }));

    expect(await result.json()).toMatchObject({ success: true, ticket_id: ticketId });
    const [image] = parseAttachmentMarkdown(update.mock.calls[0][0].message).attachments;
    expect(image.label).toContain('スクリーンショット');
    const path = new URL(image.url, 'https://acti.example.test').searchParams.get('path');
    expect(path).toBe(upload.mock.calls[0][0]);
    mocks.createClient.mockReturnValue(db);
    expect((await get(path!, ownerId)).status).toBe(302);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(paths)('only signs the form attachment for its owner or an admin: %s', async (path) => {
    expect((await get(path, null)).status).toBe(401);
    expect((await get(path, otherId)).status).toBe(404);
    expect(createSignedUrl).not.toHaveBeenCalled();

    for (const userId of [ownerId, adminId]) {
      const response = await get(path, userId);
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(signedUrl);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(createSignedUrl).toHaveBeenCalledTimes(2);
  });

  it('continues to reject arbitrary three-segment paths', async () => {
    expect((await get(`support/${ticketId}/unrecognized.png`, adminId)).status).toBe(404);
    expect(createSignedUrl).not.toHaveBeenCalled();
  });
});
