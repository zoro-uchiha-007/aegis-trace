import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const hasMapbox = Boolean(process.env.MAPBOX_TOKEN?.trim());

  if (hasMapbox) {
    return NextResponse.json({
      provider: 'mapbox',
      tileUrl: '/api/map-tiles/{z}/{x}/{y}',
      tileSize: 512,
      maxZoom: 22,
      attribution: '&copy; Mapbox &copy; OpenStreetMap contributors',
    });
  }

  return NextResponse.json({
    provider: 'esri',
    tileUrl:
      'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    tileSize: 256,
    maxZoom: 16,
    attribution: '&copy; Esri &copy; OpenStreetMap contributors',
  });
}
