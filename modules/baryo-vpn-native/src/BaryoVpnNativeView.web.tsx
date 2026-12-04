import * as React from 'react';

import { BaryoVpnNativeViewProps } from './BaryoVpnNative.types';

export default function BaryoVpnNativeView(props: BaryoVpnNativeViewProps) {
  return (
    <div>
      <iframe
        style={{ flex: 1 }}
        src={props.url}
        onLoad={() => props.onLoad({ nativeEvent: { url: props.url } })}
      />
    </div>
  );
}
