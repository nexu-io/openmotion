import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { assetMediaUrl, type AssetReference } from '../../../shared/asset-library';
import type { ScenarioId } from '../../../shared/scenarios';
import { useI18n } from '../i18n/I18n';
import { RemixIcon } from '../icons/RemixIcons';
import { uploadLibraryAsset } from '../motion/assetClient';
import { reportAdsClick, reportAdsRecreateModalShown, reportAdsReferenceUpload } from './adsTracking';
import type { CuratedAdTemplate } from './curatedAdTemplates';

const RATIO_CHOICES = [
  { id: '3:4', css: '3 / 4', zh: '手机 3:4', en: 'Mobile 3:4' },
  { id: '9:16', css: '9 / 16', zh: '手机 9:16', en: 'Mobile 9:16' },
  { id: '1:1', css: '1 / 1', zh: '方图 1:1', en: '1:1 Square' },
  { id: '16:9', css: '16 / 9', zh: 'Web 16:9', en: 'Web 16:9' },
] as const;

export type RecreateSinglePayload = {
  template: CuratedAdTemplate;
  brand: string;
  sellingPoint: string;
  priceTag: string;
  aspect: string;
  sizePack?: 'single' | 'multi-store' | 'multi-channel';
  customProductPreview?: string | null;
  uploadedReference?: { reference: AssetReference; name: string } | null;
};

export function AdsTemplateRecreateDialog({
  template,
  initialAspect,
  onClose,
  onCreateSingle,
  onUpgradeToKit,
}: {
  template: CuratedAdTemplate;
  initialAspect?: string;
  onClose: () => void;
  onCreateSingle: (payload: RecreateSinglePayload) => void;
  onUpgradeToKit?: (scenarioId: ScenarioId, payload: RecreateSinglePayload) => void;
  onOpenSkill?: (skillId: string) => void;
}) {
  const { locale } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const isGameTemplate = template.id.startsWith('game-tpl-');
  const [brand, setBrand] = useState('');
  const [sellingPoint, setSellingPoint] = useState('');
  const [priceTag, setPriceTag] = useState('');
  const [aspect, setAspect] = useState<string>(initialAspect ?? (isGameTemplate ? '16:9' : template.aspect ?? '3:4'));
  const [sizePack, setSizePack] = useState<'single' | 'multi-store' | 'multi-channel'>(() =>
    isGameTemplate ? 'multi-store' : 'single',
  );
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [uploadedName, setUploadedName] = useState<string>('');
  const [uploadedReference, setUploadedReference] = useState<{ reference: AssetReference; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const shownTemplateRef = useRef<string | null>(null);

  useEffect(() => {
    if (shownTemplateRef.current === template.id) return;
    shownTemplateRef.current = template.id;
    reportAdsRecreateModalShown(template.id);
  }, [template.id]);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const cleanName = file.name.replace(/\.[^.]+$/, '');
    setUploadedName(cleanName);
    setUploadError(null);
    if (!brand.trim()) {
      setBrand(cleanName.slice(0, 24));
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);

    setUploading(true);
    try {
      const asset = await uploadLibraryAsset(file);
      const ref: AssetReference = { assetId: asset.id, versionId: asset.currentVersionId };
      setUploadedReference({ reference: ref, name: asset.name || cleanName });
      setUploadedPreview(assetMediaUrl(asset.id, asset.currentVersionId));
      reportAdsReferenceUpload(1, 1);
    } catch {
      setUploadedReference(null);
      setUploadError(isZh ? '商品图上传失败，请重试或进入工作台后再上传' : 'Upload failed. Retry or upload inside the studio.');
      reportAdsReferenceUpload(1, 0);
    } finally {
      setUploading(false);
    }
  };

  const applySample = (kind: 'serum' | 'tote' | 'monolith' | 'kitefall') => {
    if (kind === 'monolith') {
      setBrand('PALE MERIDIAN');
      setSellingPoint(
        isZh
          ? '雪谷发光巨构与红围巾独行骑士，自动覆盖 1024×500 / 1:1 / 462×174 全商店比例'
          : 'Colossal golden monolith & crimson-scarf rider across all store ratios',
      );
      setPriceTag(isZh ? '免费试玩' : 'Play Free');
      return;
    }
    if (kind === 'kitefall') {
      setBrand('KITEFALL');
      setSellingPoint(
        isZh
          ? '御风女剑士跃过金色日落浮空岛，3 秒强动作钩子 + 立即试玩引导'
          : 'Wind-borne swordswoman gliding over sunlit floating islands · 3s hook',
      );
      setPriceTag(isZh ? 'TapTap 预约' : 'Wishlist Now');
      return;
    }
    if (kind === 'serum') {
      setBrand(isZh ? 'LUMEN 琥珀焕亮精华' : 'LUMEN Amber Glow Serum');
      setSellingPoint(isZh ? '3 秒吸收不粘腻，早 C 晚 A 焕亮礼盒限时立减' : 'Instant glow hydration · Limited gift edition');
      setPriceTag(isZh ? '¥299' : '$48');
      return;
    }
    setBrand(isZh ? 'NORTHLINE 假日皮质托特包' : 'NORTHLINE Weekender Tote');
    setSellingPoint(isZh ? '头层小牛皮与黄铜五金，16 寸登机大容量' : 'Full-grain Italian leather · Fits 16" laptop');
    setPriceTag(isZh ? '¥599' : '$79');
  };

  const activeChoice = RATIO_CHOICES.find(item => item.id === aspect) ?? RATIO_CHOICES[0];
  const targetScenarioId: ScenarioId = template.scenarioId ?? 'black-friday';
  const payload: RecreateSinglePayload = {
    template,
    brand: brand.trim() || template.brand,
    sellingPoint: sellingPoint.trim() || (isZh ? template.subZh : template.subEn),
    priceTag: priceTag.trim(),
    aspect,
    sizePack,
    customProductPreview: uploadedPreview,
    uploadedReference,
  };

  const hasLiveOverlay = Boolean(brand.trim() || priceTag.trim());

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop forceRender className="om-ads-recreate-backdrop" />
        <Dialog.Popup
          className="om-ads-recreate-dialog"
          aria-label={isZh ? `做同款：${template.titleZh}` : `Recreate: ${template.titleEn}`}
        >
          {/* Left: Pure Unobstructed Artwork Preview Stage */}
          <div className="om-ads-recreate-stage">
            <div className="om-ads-recreate-stage-canvas">
              <div
                className="om-ads-recreate-frame"
                data-ratio={activeChoice.id}
                style={{ aspectRatio: activeChoice.css }}
              >
                <img src={template.poster} alt={isZh ? template.titleZh : template.titleEn} />
                {uploadedPreview && (
                  <div className="om-ads-recreate-sku-badge">
                    <img src={uploadedPreview} alt="" />
                    <span>{isZh ? '已替换商品' : 'Your product'}</span>
                  </div>
                )}
                {hasLiveOverlay && (
                  <div className="om-ads-recreate-live-preview">
                    {priceTag.trim() && <span className="om-ads-recreate-price">{priceTag.trim()}</span>}
                    {brand.trim() && <strong>{brand.trim()}</strong>}
                    {sellingPoint.trim() && <small>{sellingPoint.trim()}</small>}
                  </div>
                )}
              </div>
            </div>
            <div className="om-ads-recreate-stage-foot">
              <span className="om-ads-recreate-stage-title">{isZh ? template.titleZh : template.titleEn}</span>
              <span className="om-ads-tpl-format" data-wide={activeChoice.id === '16:9' || undefined}>
                {isZh ? activeChoice.zh : activeChoice.en}
              </span>
            </div>
            {template.whyConvertsZh && (
              <p className="om-ads-recreate-note">
                {isZh ? template.whyConvertsZh : template.whyConvertsEn}
              </p>
            )}
          </div>

          {/* Right: Streamlined Pure-Outline Creation Panel */}
          <div className="om-ads-recreate-panel">
            <header className="om-ads-recreate-head">
              <div>
                <h2 className="om-ads-recreate-title">{isZh ? '一键做同款' : 'Recreate this template'}</h2>
                <p className="om-ads-recreate-sub">
                  {isGameTemplate
                    ? isZh
                      ? '换上你的游戏画面与卖点，自动沿用构图并延展全部商店比例'
                      : 'Swap in your game visuals & copy — sized cleanly across store placements'
                    : isZh
                      ? '换上你的商品图和卖点，自动沿用原模板光影与构图'
                      : 'Swap in your product and copy while keeping the layout'}
                </p>
              </div>
              <IconButton
                aria-label={isZh ? '关闭' : 'Close'}
                icon={<RemixIcon name="close-line" size={18} />}
                onClick={onClose}
              />
            </header>

            {/* Upload Product / Game Photo + Inline Sample Fill */}
            <div className="om-ads-recreate-group">
              <div className="om-ads-recreate-label-row">
                <span>
                  {isGameTemplate
                    ? isZh
                      ? '游戏画面 / 角色图（可选）'
                      : 'Game capture / art (optional)'
                    : isZh
                      ? '商品图（可选）'
                      : 'Product photo (optional)'}
                </span>
                <div className="om-ads-recreate-samples">
                  {isGameTemplate ? (
                    <>
                      <Button variant="plain" type="button" className="om-ads-recreate-sample-link" onClick={() => applySample('monolith')}>
                        {isZh ? '试填：Pale Meridian' : 'Try Pale Meridian'}
                      </Button>
                      <span aria-hidden="true">·</span>
                      <Button variant="plain" type="button" className="om-ads-recreate-sample-link" onClick={() => applySample('kitefall')}>
                        {isZh ? 'Kitefall' : 'Try Kitefall'}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="plain" type="button" className="om-ads-recreate-sample-link" onClick={() => applySample('serum')}>
                        {isZh ? '试填：琥珀精华' : 'Try Serum'}
                      </Button>
                      <span aria-hidden="true">·</span>
                      <Button variant="plain" type="button" className="om-ads-recreate-sample-link" onClick={() => applySample('tote')}>
                        {isZh ? '皮质托特包' : 'Try Tote'}
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <Button
                variant="plain"
                type="button"
                className="om-ads-recreate-upload"
                data-filled={Boolean(uploadedPreview) || undefined}
                onClick={() => fileRef.current?.click()}
              >
                {uploadedPreview ? (
                  <>
                    <img src={uploadedPreview} alt="" className="om-ads-recreate-upload-thumb" />
                    <span className="om-ads-recreate-upload-copy">
                      <strong>{uploadedName || (isZh ? '已上传参考图' : 'Image uploaded')}</strong>
                      <small>{uploading ? (isZh ? '正在上传至素材库…' : 'Uploading to library…') : (isZh ? '点击更换' : 'Replace image')}</small>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="om-ads-recreate-upload-ico">
                      <RemixIcon name="upload-2-line" size={16} />
                    </span>
                    <span className="om-ads-recreate-upload-copy">
                      <strong>{isGameTemplate ? (isZh ? '上传游戏截图 / 角色' : 'Upload game screenshot') : isZh ? '上传商品图' : 'Upload product image'}</strong>
                      <small>{isGameTemplate ? (isZh ? '也可进工作台 0 上传直选 OpenGame 游戏' : 'Or pick your OpenGame directly in studio') : isZh ? '支持透明底或实拍图' : 'PNG cutout or studio photo'}</small>
                    </span>
                  </>
                )}
              </Button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={event => void handleFileChange(event)} />
              {uploadError && <p className="om-ads-recreate-note" role="alert">{uploadError}</p>}
            </div>

            {/* Minimal Pure-Outline Inputs */}
            <div className="om-ads-recreate-group">
              <div className="om-ads-recreate-label-row">
                <span>{isGameTemplate ? (isZh ? '游戏信息' : 'Game details') : isZh ? '商品信息' : 'Product details'}</span>
              </div>
              <div className="om-ads-recreate-inputs">
                <div className="om-ads-recreate-two-col">
                  <input
                    type="text"
                    className="om-ads-recreate-input"
                    value={brand}
                    placeholder={
                      isGameTemplate
                        ? isZh
                          ? `游戏名（如 ${template.brand}）`
                          : `Game title (${template.brand})`
                        : isZh
                          ? `品牌 / 商品名（如 ${template.brand}）`
                          : `Brand / product (${template.brand})`
                    }
                    onChange={e => setBrand(e.target.value)}
                  />
                  <input
                    type="text"
                    className="om-ads-recreate-input"
                    value={priceTag}
                    placeholder={isGameTemplate ? (isZh ? '行动角标（如 免费试玩）' : 'CTA badge (optional)') : isZh ? '价格标签（选填）' : 'Offer badge (optional)'}
                    onChange={e => setPriceTag(e.target.value)}
                  />
                </div>
                <input
                  type="text"
                  className="om-ads-recreate-input"
                  value={sellingPoint}
                  placeholder={
                    isGameTemplate
                      ? isZh
                        ? '主角、场景与氛围（选填，不填自动沿用模板风格）'
                        : 'Hero, setting, and mood (optional)'
                      : isZh
                        ? '核心卖点（选填，不填自动沿用模板风格）'
                        : 'Key selling point (optional)'
                  }
                  onChange={e => setSellingPoint(e.target.value)}
                />
              </div>
            </div>

            {/* Device & Output Aspect Ratio + Multi-Size Pack */}
            <div className="om-ads-recreate-group">
              <div className="om-ads-recreate-label-row">
                <span>{isZh ? '输出尺寸' : 'Output size'}</span>
                <span className="om-ads-recreate-pack-hint">
                  {sizePack === 'multi-store'
                    ? '1024×500 · 462×174 · 1:1 · 9:16'
                    : sizePack === 'multi-channel'
                      ? '16:9 · 3:4 · 9:16'
                      : isZh
                        ? '单张规格'
                        : 'Single ratio'}
                </span>
              </div>
              <div className="om-ads-recreate-pack-row" role="group" aria-label={isZh ? '多尺寸套餐' : 'Multi-size pack'}>
                <Button
                  variant="plain"
                  type="button"
                  className="om-ads-recreate-pack-btn"
                  aria-pressed={sizePack !== 'single'}
                  onClick={() => {
                    const targetPack = isGameTemplate ? 'multi-store' : 'multi-channel';
                    setSizePack(prev => (prev === 'single' ? targetPack : 'single'));
                  }}
                >
                  <RemixIcon name="stack-line" size={13} />
                  <span>
                    {isGameTemplate
                      ? isZh
                        ? '一图出全商店 4 尺寸'
                        : 'All 4 Store Sizes'
                      : isZh
                        ? '一图出全渠道 3 尺寸'
                        : 'All 3 Channel Sizes'}
                  </span>
                </Button>
              </div>
              <div className="om-ads-recreate-ratios" role="group" aria-label={isZh ? '输出尺寸' : 'Output size'}>
                {RATIO_CHOICES.map(choice => (
                  <Button
                    key={choice.id}
                    variant="plain"
                    type="button"
                    className="om-ads-recreate-ratio-btn"
                    aria-pressed={sizePack === 'single' && aspect === choice.id}
                    onClick={() => {
                      setSizePack('single');
                      setAspect(choice.id);
                    }}
                  >
                    {isZh ? choice.zh : choice.en}
                  </Button>
                ))}
              </div>
            </div>

            {/* Clean Dual Actions */}
            <div className="om-ads-recreate-actions">
              <Button
                type="button"
                size="lg"
                variant="primary"
                className="om-ads-recreate-primary"
                disabled={uploading}
                onClick={() => {
                  reportAdsClick('ads_recreate', 'start_use', {
                    templateId: template.id,
                    templateAction: 'recreate_submit',
                    modality: template.createModality === 'video' ? 'video' : 'image',
                    promptEdited: Boolean(brand.trim() || sellingPoint.trim() || priceTag.trim() || uploadedReference),
                  });
                  onCreateSingle(payload);
                }}
              >
                <span>
                  {uploading
                    ? isZh
                      ? '正在上传参考图…'
                      : 'Uploading…'
                    : sizePack === 'multi-store'
                      ? isZh
                        ? '生成全商店 4 尺寸'
                        : 'Generate 4 store sizes'
                      : sizePack === 'multi-channel'
                        ? isZh
                          ? '生成全渠道 3 尺寸'
                          : 'Generate 3 channel sizes'
                        : isZh
                          ? '生成同款单图'
                          : 'Generate creative'}
                </span>
              </Button>

              {onUpgradeToKit && (
                <Button
                  variant="plain"
                  type="button"
                  className="om-ads-recreate-upsell"
                  disabled={uploading}
                  onClick={() => {
                    reportAdsClick('ads_recreate', 'open_studio', {
                      templateId: template.id,
                      sceneId: targetScenarioId,
                    });
                    onUpgradeToKit(targetScenarioId, payload);
                  }}
                >
                  <span className="om-ads-recreate-upsell-copy">
                    <strong>
                      {isGameTemplate
                        ? isZh
                          ? '扩展为游戏宣发全套'
                          : 'Expand into full game launch kit'
                        : isZh
                          ? '扩展为整套卖货物料'
                          : 'Expand into full campaign kit'}
                    </strong>
                    <small>
                      {isGameTemplate
                        ? isZh
                          ? '商店封面 · 实机截图 · 预告片 · 社媒'
                          : 'Covers · Store Shots · Trailer · Social'
                        : isZh
                          ? '主图 · 详情页 · 短片 · 社媒'
                          : 'Hero · Detail · Video · Social'}
                    </small>
                  </span>
                  <RemixIcon name="arrow-right-line" size={16} />
                </Button>
              )}
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
