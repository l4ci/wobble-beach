/**
 * Navigation in `app/`, in one folder:
 * - `wire.ts`: binds history, links and leave guards to the screen router (`buildNavigation`, `bindNavigationEvents`).
 * - `url-navigation.ts`: URL path and history entries (`createUrlNavigation`).
 * - `screen-routes.ts`: the route table and screen opening (`createScreenRoutes`).
 * - `settings-navigation.ts`: where Settings returns to (`createSettingsNavigation`).
 * Importers use the module files directly; this index only names the parts.
 */
export { buildNavigation, bindNavigationEvents, createDestinationState } from './wire';
export { createUrlNavigation, type NavigationSource } from './url-navigation';
export { createScreenRoutes } from './screen-routes';
export { createSettingsNavigation, type SettingsNavigationState } from './settings-navigation';
