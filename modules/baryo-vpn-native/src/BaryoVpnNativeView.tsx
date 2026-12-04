import { requireNativeView } from 'expo';
import * as React from 'react';

import { BaryoVpnNativeViewProps } from './BaryoVpnNative.types';

const NativeView: React.ComponentType<BaryoVpnNativeViewProps> =
  requireNativeView('BaryoVpnNative');

export default function BaryoVpnNativeView(props: BaryoVpnNativeViewProps) {
  return <NativeView {...props} />;
}
