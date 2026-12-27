import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaSourceInfo } from './types/editor';
import { LandingCapture } from './components/LandingCapture';
import { EditorWorkspace } from './components/EditorWorkspace';

export default function App() {
  const [media, setMedia] = useState<MediaSourceInfo | null>(null);
  const currentUrlRef = useRef<string | null>(null);

  const revokeUrl = useCallback((url: string | null) => {
    if (url && url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  }, []);

  const handleMediaReady = useCallback(
    (nextMedia: MediaSourceInfo) => {
      if (currentUrlRef.current && currentUrlRef.current !== nextMedia.url) {
        revokeUrl(currentUrlRef.current);
      }
      currentUrlRef.current = nextMedia.url;
      setMedia(nextMedia);
    },
    [revokeUrl]
  );

  const handleBackToLanding = useCallback(() => {
    revokeUrl(currentUrlRef.current);
    currentUrlRef.current = null;
    setMedia(null);
  }, [revokeUrl]);

  useEffect(() => {
    return () => {
      revokeUrl(currentUrlRef.current);
    };
  }, [revokeUrl]);

  if (!media) {
    return <LandingCapture onMediaReady={handleMediaReady} />;
  }

  return (
    <EditorWorkspace
      key={media.url}
      media={media}
      onReplaceMedia={handleMediaReady}
      onBackToLanding={handleBackToLanding}
    />
  );
}
