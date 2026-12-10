import { useEffect, useState } from 'react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import {
  Button,
  Checkbox,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@joy-ride/ui/controls';
import type { VehiclePreset } from '@joy-ride/engine/vehicles';
import { imageDataUri, vehicleCode, vehicleFilename, vehicleImageFilename } from './vehicle-export';

export function useVehicleSetup({
  draft,
  imagePrompt,
  onReplaceImage,
  onDownloadImage,
}: {
  draft: VehiclePreset;
  imagePrompt: string;
  onReplaceImage: () => void;
  onDownloadImage: () => void;
}) {
  const [embedImage, setEmbedImage] = useState(false);
  const [format, setFormat] = useState<'javascript' | 'html'>('javascript');
  const [description, setDescription] = useState(draft.name);
  const [prepared, setPrepared] = useState<{ source: string; data: string } | null>(null);
  const [imageError, setImageError] = useState('');
  const source = draft.image?.src;
  useEffect(() => {
    let cancelled = false;
    setImageError('');
    if (!embedImage || !source) return;
    void imageDataUri(source).then(
      (data) => {
        if (!cancelled) setPrepared({ source, data });
      },
      () => {
        if (!cancelled) setImageError('Could not prepare the image. Try downloading it instead.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [embedImage, source]);
  const filename = vehicleImageFilename(draft);
  const image = embedImage
    ? prepared && prepared.source === source
      ? prepared.data
      : null
    : `./${filename}`;
  const code = image ? vehicleCode(draft, { imageSrc: image, format }) : '';
  const displayed =
    embedImage && image ? code.replace(image, image.slice(0, image.indexOf(',') + 1) + '…') : code;
  const prompt = imagePrompt.replaceAll(
    '{{vehicle}}',
    description.trim() || 'the vehicle I describe',
  );
  const imageStep = (
    <section className="grid min-w-0 gap-3" aria-labelledby="creator-image-heading" data-jr-ui="">
      <h2 id="creator-image-heading" className="m-0 text-lg font-semibold tracking-tight">
        <span className="mr-2 text-sm font-mono text-muted-foreground">1.</span>Your vehicle image
      </h2>
      <Tabs defaultValue="image">
        <TabsList aria-label="Vehicle artwork source">
          <TabsTrigger value="image">Image</TabsTrigger>
          <TabsTrigger value="prompt">Prompt your AI</TabsTrigger>
        </TabsList>
        <TabsContent value="image" className="grid gap-3 pt-2">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={onReplaceImage}>
              Replace image
            </Button>
            <Button size="sm" variant="ghost" disabled={!draft.image} onClick={onDownloadImage}>
              Download image
            </Button>
          </div>
          <p className="m-0 text-xs leading-5 text-muted-foreground">
            Use a transparent top-down image with the nose pointing right. Joy Ride draws the tires
            for you.
          </p>
        </TabsContent>
        <TabsContent value="prompt" className="grid gap-3 pt-2">
          <label className="grid gap-2 text-sm font-medium">
            What would you like to drive?
            <Input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="A make and model, a delivery van, a lunar rover…"
            />
          </label>
          <p className="m-0 text-xs leading-5 text-muted-foreground">
            Copy this prompt into your AI image generator, then upload the result using Replace
            image. It uses the same artwork prompt as the repository.
          </p>
          <CodeBlock
            code={prompt}
            language="text"
            title="Vehicle image prompt"
            maxHeight={220}
            compact
            wrap
          />
        </TabsContent>
      </Tabs>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={embedImage} onCheckedChange={(value) => setEmbedImage(!!value)} />
        Embed image as Base64
      </label>
      <p className="m-0 text-xs leading-5 text-muted-foreground">
        {embedImage ? (
          'One self-contained code file. No separate image download needed.'
        ) : (
          <>
            Save <code>{filename}</code> beside your vehicle’s JavaScript file.
          </>
        )}
      </p>
    </section>
  );
  const useSteps = (
    <div className="grid gap-9 border-t border-border pt-8" data-jr-ui="">
      <section className="grid min-w-0 gap-3" aria-labelledby="creator-install-heading">
        <h2 id="creator-install-heading" className="m-0 text-xl font-semibold tracking-tight">
          <span className="mr-2 text-sm font-mono text-muted-foreground">2.</span>Install Joy Ride
          on your page
        </h2>
        <Tabs value={format} onValueChange={(value) => setFormat(value as typeof format)}>
          <TabsList aria-label="Vehicle installation format">
            <TabsTrigger value="javascript">JavaScript</TabsTrigger>
            <TabsTrigger value="html">HTML</TabsTrigger>
          </TabsList>
          <TabsContent value="javascript" className="grid gap-3 pt-2">
            <p className="m-0 text-sm text-muted-foreground">
              Install the package in your project, then use the code below.
            </p>
            <CodeBlock
              code="npm install @joy-ride/game"
              language="shell"
              title="Install the package"
              compact
            />
          </TabsContent>
          <TabsContent value="html" className="grid gap-3 pt-2">
            <p className="m-0 text-sm text-muted-foreground">
              No package install needed. Save Step 3 as <code>{vehicleFilename(draft)}.js</code> and
              add this before your closing body tag.
            </p>
            <CodeBlock
              code={`<script type="module" src="./${vehicleFilename(draft)}.js"></script>`}
              language="html"
              title="Load your vehicle"
              compact
              wrap
            />
          </TabsContent>
        </Tabs>
      </section>
      <section className="grid min-w-0 gap-3" aria-labelledby="creator-code-heading">
        <h2 id="creator-code-heading" className="m-0 text-xl font-semibold tracking-tight">
          <span className="mr-2 text-sm font-mono text-muted-foreground">3.</span>Define your
          vehicle and go
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          This code updates as you tune. It defines your vehicle, then starts Joy Ride with it.
        </p>
        {code ? (
          <CodeBlock
            code={displayed}
            copyValue={code}
            language="javascript"
            title="Vehicle code"
            maxHeight={500}
            compact
            wrap
          />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {imageError || 'Preparing your image…'}
          </p>
        )}
        {embedImage && code && (
          <p className="m-0 text-xs text-muted-foreground">
            The preview shortens the image URI. Copy includes the complete image and code.
          </p>
        )}
      </section>
    </div>
  );
  return { imageStep, useSteps };
}
