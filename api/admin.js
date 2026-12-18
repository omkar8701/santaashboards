// POST /api/admin  { action, ... }
// Password-protected organiser API. Only this endpoint can see all assignments.
const { db, signToken, safeEqual, newCode, readBody, send, adminFromReq } = require('./_lib');

async function overview() {
  const [{ data: settings, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
    db().from('game_settings').select('status').eq('id', 1).single(),
    db().from('participants')
      .select('id,name,access_code,has_spun,assigned_to,spun_at')
      .order('sort_order'),
  ]);
  if (e1 || e2) throw e1 || e2;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const booked = new Set(rows.filter((r) => r.assigned_to).map((r) => r.assigned_to));
  return {
    status: settings.status,
    total: rows.length,
    spunCount: rows.filter((r) => r.has_spun).length,
    participants: rows.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.access_code,
      hasSpun: r.has_spun,
      spunAt: r.spun_at,
      assignedName: r.assigned_to ? byId.get(r.assigned_to).name : null,
      booked: booked.has(r.id),
    })),
    bookedNames: rows.filter((r) => booked.has(r.id)).map((r) => r.name),
    availableNames: rows.filter((r) => !booked.has(r.id)).map((r) => r.name),
  };
}

async function anySpun() {
  const { count, error } = await db().from('participants').select('id', { count: 'exact', head: true }).eq('has_spun', true);
  if (error) throw error;
  return (count || 0) > 0;
}

const fail = (res, msg, status = 400) => send(res, status, { error: msg });

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  try {
    const body = await readBody(req);
    const { action } = body;

    if (action === 'login') {
      const pw = process.env.ADMIN_PASSWORD;
      if (!pw) return fail(res, 'ADMIN_PASSWORD is not configured on the server.', 500);
      await new Promise((r) => setTimeout(r, 400)); // slows down password guessing
      if (!safeEqual(body.password || '', pw)) return fail(res, 'Wrong password.', 401);
      return send(res, 200, { token: signToken({ role: 'admin' }, 60 * 60 * 8) });
    }

    if (!adminFromReq(req)) return fail(res, 'Admin sign-in required.', 401);

    switch (action) {
      case 'overview':
        return send(res, 200, await overview());

      case 'add': {
        const name = String(body.name || '').trim();
        if (!name || name.length > 40) return fail(res, 'Enter a name (max 40 characters).');
        if (await anySpun()) return fail(res, 'Spins already exist. Reset the game before changing names.', 409);
        const { error } = await db().from('participants').insert({ name, access_code: newCode() });
        if (error) return fail(res, error.code === '23505' ? 'That name already exists.' : error.message, 409);
        return send(res, 200, await overview());
      }

      case 'rename': {
        const name = String(body.name || '').trim();
        if (!name || name.length > 40) return fail(res, 'Enter a name (max 40 characters).');
        if (await anySpun()) return fail(res, 'Spins already exist. Reset the game before changing names.', 409);
        const { error } = await db().from('participants').update({ name }).eq('id', body.id);
        if (error) return fail(res, error.code === '23505' ? 'That name already exists.' : error.message, 409);
        return send(res, 200, await overview());
      }

      case 'remove': {
        if (await anySpun()) return fail(res, 'Spins already exist. Reset the game before removing names.', 409);
        const { error } = await db().from('participants').delete().eq('id', body.id);
        if (error) return fail(res, error.message, 409);
        return send(res, 200, await overview());
      }

      case 'newcode': {
        const { error } = await db().from('participants')
          .update({ access_code: newCode(), failed_attempts: 0, locked_until: null }).eq('id', body.id);
        if (error) return fail(res, error.message, 409);
        return send(res, 200, await overview());
      }

      case 'status': {
        if (!['setup', 'open', 'closed'].includes(body.status)) return fail(res, 'Invalid status.');
        if (body.status === 'open') {
          const { count } = await db().from('participants').select('id', { count: 'exact', head: true });
          if ((count || 0) < 2) return fail(res, 'Add at least two participants first.', 409);
        }
        if (body.status === 'setup' && (await anySpun())) return fail(res, 'Use "Reset game" to go back to setup.', 409);
        const { error } = await db().from('game_settings').update({ status: body.status }).eq('id', 1);
        if (error) return fail(res, error.message, 500);
        return send(res, 200, await overview());
      }

      case 'reset': {
        const { error } = await db().rpc('reset_game');
        if (error) return fail(res, error.message, 500);
        return send(res, 200, await overview());
      }

      default:
        return fail(res, 'Unknown action.');
    }
  } catch (e) {
    console.error('admin error', e);
    return send(res, 500, { error: 'Server error. Please try again.' });
  }
};
