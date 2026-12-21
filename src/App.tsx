import { ReactFlowProvider } from '@xyflow/react';
import { useEffect } from 'react';
import { bindEngine } from './store/bindEngine';
import { AudioStatus } from './ui/AudioStatus';
import { Canvas } from './ui/Canvas';
import { Palette } from './ui/Palette';

export function App() {
  useEffect(() => bindEngine(), []);

  return (
    <ReactFlowProvider>
      <div className="app">
        <Canvas />
        <Palette />
        <AudioStatus />
      </div>
    </ReactFlowProvider>
  );
}
