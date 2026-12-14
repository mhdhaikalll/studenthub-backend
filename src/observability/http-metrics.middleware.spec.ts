import type { Request } from 'express';
import { routeLabel } from './http-metrics.middleware';

describe('routeLabel', () => {
  it('uses the route template, never the raw path', () => {
    const req = {
      baseUrl: '',
      route: { path: '/admin/users/:userId' },
      originalUrl: '/admin/users/6f1c2b9e-0000-4000-8000-000000000000',
    } as unknown as Request;
    expect(routeLabel(req)).toBe('/admin/users/:userId');
  });

  it('collapses unmatched requests into one label', () => {
    expect(
      routeLabel({ originalUrl: '/wp-login.php' } as unknown as Request),
    ).toBe('unmatched');
  });
});
