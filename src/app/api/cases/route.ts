import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ data: null, offline: true });
  }

  const { searchParams } = new URL(request.url);
  const caseId = searchParams.get('caseId') || 'CASE-2026-00124';
  const type = searchParams.get('type') || 'case';

  try {
    if (type === 'case') {
      const { data, error } = await supabase
        .from('cases')
        .select('*')
        .eq('id', caseId)
        .single();
      if (error || !data) return NextResponse.json({ data: null });
      return NextResponse.json({ data });
    }

    if (type === 'findings') {
      const { data, error } = await supabase
        .from('case_findings')
        .select('*')
        .eq('case_id', caseId)
        .order('stage', { ascending: true });
      if (error) return NextResponse.json({ data: null });
      return NextResponse.json({ data: data || [] });
    }

    if (type === 'hops') {
      const { data, error } = await supabase
        .from('route_hops')
        .select('*')
        .eq('case_id', caseId)
        .order('hop_order', { ascending: true });
      if (error) return NextResponse.json({ data: null });
      return NextResponse.json({ data: data || [] });
    }

    if (type === 'ioc') {
      const { data, error } = await supabase
        .from('ioc')
        .select('*')
        .eq('case_id', caseId);
      if (error) return NextResponse.json({ data: null });
      return NextResponse.json({ data: data || [] });
    }

    if (type === 'graph') {
      const [nodesRes, edgesRes] = await Promise.all([
        supabase.from('ioc').select('*').eq('case_id', caseId),
        supabase.from('threat_graph_edges').select('*').eq('case_id', caseId),
      ]);
      if (nodesRes.error || edgesRes.error) return NextResponse.json({ data: null });
      return NextResponse.json({
        data: {
          nodes: nodesRes.data || [],
          edges: edgesRes.data || [],
        },
      });
    }

    if (type === 'logs') {
      const { data, error } = await supabase
        .from('audit_log')
        .select('*')
        .eq('case_id', caseId)
        .order('created_at', { ascending: false });
      if (error) return NextResponse.json({ data: null });
      return NextResponse.json({ data: data || [] });
    }

    return NextResponse.json({ error: 'Invalid query type' }, { status: 400 });
  } catch {
    return NextResponse.json({ data: null, offline: true });
  }
}

export async function POST(request: NextRequest) {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, offline: true });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  try {
    if (body.action === 'updateStatus') {
      const { caseId, status, actionDescription } = body;
      await supabase
        .from('cases')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', caseId);

      if (actionDescription) {
        await supabase.from('audit_log').insert({
          case_id: caseId,
          actor: 'C. Vance (SOC Lead)',
          action: actionDescription,
        });
      }
      return NextResponse.json({ ok: true });
    }

    if (body.action === 'logAudit' && body.log) {
      await supabase.from('audit_log').insert(body.log);
      return NextResponse.json({ ok: true });
    }

    if (body.action === 'syncAnalysis' && body.analysis) {
      const { analysis, log } = body;
      if (analysis.caseRecord) {
        await supabase.from('cases').upsert(analysis.caseRecord);
      }
      if (Array.isArray(analysis.allFindings)) {
        for (const finding of analysis.allFindings) {
          await supabase.from('case_findings').upsert(finding);
        }
      }
      if (Array.isArray(analysis.routeHops)) {
        for (const hop of analysis.routeHops) {
          await supabase.from('route_hops').upsert(hop);
        }
      }
      if (Array.isArray(analysis.threatGraph?.nodes)) {
        for (const node of analysis.threatGraph.nodes) {
          await supabase.from('ioc').upsert(node);
        }
      }
      if (Array.isArray(analysis.threatGraph?.edges)) {
        for (const edge of analysis.threatGraph.edges) {
          await supabase.from('threat_graph_edges').upsert(edge);
        }
      }
      if (log) {
        await supabase.from('audit_log').insert(log);
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch {
    return NextResponse.json({ ok: false, offline: true });
  }
}
