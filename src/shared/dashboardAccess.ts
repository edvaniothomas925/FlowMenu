export interface StaffDashboardPermissions {
  canManageOrders: boolean;
  canManageAvailability: boolean;
  ordersFeatureEnabled: boolean;
}

export type StaffDashboardSection = 'overview' | 'orders' | 'products' | 'restaurants';

/**
 * Existing STAFF permissions are intentionally narrow. Keep account/admin
 * areas hidden until the permission model explicitly grants those capabilities.
 * Establishments remains visible so a user assigned to multiple restaurants can
 * switch between them.
 */
export function getStaffDashboardSections(
  permissions: StaffDashboardPermissions,
): StaffDashboardSection[] {
  return [
    'overview',
    ...(permissions.canManageOrders && permissions.ordersFeatureEnabled ? (['orders'] as const) : []),
    ...(permissions.canManageAvailability ? (['products'] as const) : []),
    'restaurants',
  ];
}

export function isStaffDashboardSectionVisible(
  section: string,
  permissions: StaffDashboardPermissions,
): boolean {
  return getStaffDashboardSections(permissions).some((allowed) => allowed === section);
}
