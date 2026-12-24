import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function isValidCoord(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const num = Number.parseInt(value, 10);
  if (!Number.isInteger(num) || num < min || num > max) return null;
  return num;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ z: string; x: string; y: string }> | { z: string; x: string; y: string } }
) {
  const { z: zRaw, x: xRaw, y: yRaw } = await context.params;
  const z = isValidCoord(zRaw, 0, 22);
  if (z === null) {
    return NextResponse.json({ error: 'Invalid zoom level' }, { status: 400 });
  }

  const maxIndex = Math.pow(2, z) - 1;
  const x = isValidCoord(xRaw, 0, maxIndex);
  const y = isValidCoord(yRaw, 0, maxIndex);
  if (x === null || y === null) {
    return NextResponse.json({ error: 'Invalid tile coordinates' }, { status: 400 });
  }

  const mapboxToken = process.env.MAPBOX_TOKEN?.trim();
  const upstreamUrl = mapboxToken
    ? `https://api.mapbox.com/styles/v1/mapbox/dark-v11/tiles/512/${z}/${x}/${y}?access_token=${encodeURIComponent(mapboxToken)}`
    : `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${y}/${x}`;

  try {
    const upstream = await fetch(upstreamUrl, {
      headers: { Accept: 'image/*' },
      next: { revalidate: 86400 },
    });

    if (!upstream.ok) {
      return NextResponse.json({ error: 'Tile provider unavailable' }, { status: 502 });
    }

    const contentType = upstream.headers.get('content-type') || 'image/png';
    const body = await upstream.arrayBuffer();

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch map tile' }, { status: 502 });
  }
}
