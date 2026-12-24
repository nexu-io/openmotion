<div dir="rtl">

<p align="center"><img src="readme/openmotion-logo.svg" width="420" alt="OpenMotion"></p>

<p align="center"><strong>استوديو فيديو وكيلي مفتوح المصدر لإعادة إنشاء الفيديوهات وتحريرها</strong></p>

<p align="center">
  <picture>
    <source type="image/webp" srcset="readme/capcut-claude-motion-cover.webp">
    <source media="(max-width: 600px)" srcset="https://releases.open-design.ai/open-motion/media/sha256/730e1d6235820d39ba8adde42810d1165377992136a3b20290ad5d504abb527b.jpg">
    <img src="https://releases.open-design.ai/open-motion/media/sha256/730e1d6235820d39ba8adde42810d1165377992136a3b20290ad5d504abb527b.jpg" width="100%" alt="OpenMotion، استوديو فيديو وكيلي مفتوح المصدر. تظهر النسخة الأصلية لـ Dan Martell ونسخة OpenMotion المعاد إنشاؤها مع Riya جنبًا إلى جنب فوق الخط الزمني القابل للتحرير في Studio.">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/nexu-io/openmotion"><img src="readme/badges/stars.svg" alt="نجوم GitHub · 9.5k (2026-11-09)"></a>
  <a href="../package.json"><img src="readme/badges/node.svg" alt="Node.js 22.18+"></a>
  <a href="../LICENSE"><img src="readme/badges/license.svg" alt="ترخيص Apache 2.0"></a>
  <a href="https://github.com/nexu-io/open-design"><img src="readme/badges/built-by-opendesign.svg" alt="من تطوير OpenDesign"></a>
</p>

<p align="center">
  <a href="https://open-design.ai/motion/"><img src="readme/badges/website.svg" alt="موقع OpenMotion" /></a>
  <a href="https://go.open-design.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=openmotion&amp;utm_content=readme_en"><img src="readme/badges/opendesign-go.svg" alt="اشتراكات نماذج OpenDesign Go" /></a>
  <a href="https://discord.com/invite/M7NnHS9gNa"><img src="readme/badges/discord.svg" alt="انضم إلى خادم OpenMotion على Discord" /></a>
  <a href="https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=b6cs46dc-acb2-48ed-941d-c45642ead841"><img src="readme/badges/feishu.svg" alt="انضم إلى مجموعة OpenMotion على Feishu" /></a>
  <a href="https://x.com/OpenDesignHQ"><img src="readme/badges/x-opendesignhq.svg" alt="OpenDesign على X (@OpenDesignHQ)" /></a>
  <a href="https://x.com/OpenDesignDevs"><img src="readme/badges/x-opendesigndevs.svg" alt="مطورو OpenDesign على X (@OpenDesignDevs)" /></a>
  <a href="https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg"><img src="readme/badges/youtube.svg" alt="OpenDesign على YouTube" /></a>
</p>

<p align="center"><a href="#desktop-app">تطبيق سطح المكتب</a> · <a href="#quick-start">التثبيت</a> · <a href="#agent-wall">الوكلاء</a> · <a href="#showcase">حالات الاستخدام وأمثلة إعادة الإنشاء</a> · <a href="#features">لماذا OpenMotion</a> · <a href="#technical-guide">الإعداد والبنية</a> · <a href="#community">المجتمع</a></p>

<div align="center">

[English](../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **العربية**

</div>

# OpenMotion

OpenMotion هو استوديو **فيديو وكيلي متكامل ومفتوح المصدر** (**full-stack agentic video**). ارفع فيديو مرجعيًا، أو الصق رابط فيديو من وسائل التواصل، لـ **إعادة إنشائه بهوية علامتك التجارية (Brand Kit) ونصّك الخاص**.

- 🎬 **إعادة إنشاء فيديو متكاملة.** أنشئ الفيديو بكتابته بلغة HTML. يحلّل وكيلك الفيديو المرجعي، ويعيد بناء لقطاته وانتقالاتها، ويولّد الأصول الناقصة. عدّل التوقيت في Studio، وصدّر ملف MP4 من المشروع نفسه.
- 🔑 **BYOA — Bring Your Own Agent. BYOK — Bring Your Own Keys.** OpenMotion مجاني ومفتوح المصدر. أعد إنشاء الفيديوهات عبر [وكيلك المحلي](#agent-wall) بمفاتيح API الخاصة بك. تشمل الوكلاء المدعومين Claude Code و Codex و WorkBuddy.
- 🧩 يقدّم OpenMotion تنسيق **Motion.md**، وهو تنسيق Markdown لترتيب اللقطات وتوقيتها وانتقالاتها. استخدمه لمشاركة طريقة عمل فيلم العلامة التجارية لقطةً لقطة.
- 🎛️ **صور وفيديو وموسيقى وصوت.** أنشئ الأعمال الفنية بـ GPT Image 2.6، وأضف لقطة بـ Seedance 2.5، واكتب لها موسيقى بـ Suno، واروِها بـ Eleven v4. [استكشف النماذج والمزوّدين](#model-wall).

<a id="desktop-app"></a>

### تنزيل تطبيق سطح المكتب (macOS و Windows)

استخدم OpenMotion Studio داخل تطبيق سطح مكتب أصلي يعتمد على السحابة أولًا (`OpenDesign`)، ويشمل مثبّتات macOS موقّعة ومُعتمدة من Apple، ومثبّتات Windows، والاتصال التلقائي بخادم MCP المحلي الخاص بالوكيل والمدمج في التطبيق، والتحديثات التلقائية.

| المنصة | المثبّت | ملاحظات |
| --- | --- | --- |
| **macOS (Apple Silicon · Intel)** | `OpenDesign-<version>-mac-arm64.dmg` / `OpenDesign-<version>-mac-x64.dmg` | موقّع ومُعتمد |
| **Windows (x64)** | `OpenDesign-Setup-<version>-win-x64.exe` / `OpenDesign-Portable-<version>-win-x64.exe` | مثبّت (تحديث تلقائي) وإصدار Portable |

**[التنزيل من GitHub Releases (`desktop-v*`) ←](https://github.com/nexu-io/openmotion/releases)**

تُنشر إصدارات سطح المكتب المستقرة تحت وسوم مستقلة `desktop-v<version>` مع ملف `SHA256SUMS.txt`، وهي منفصلة عن إصدارات npm `v*`. هل تريد تشغيل غلاف سطح المكتب أو بناءه من المصدر؟ انظر [desktop/](../desktop/).

<a id="快速开始"></a> <a id="quick-start"></a>

### التثبيت من ChatGPT Marketplace

**تثبيت بنقرة واحدة. لا حاجة إلى أي إعداد يدوي.** بعد التثبيت، أنشئ فيديوهات الحركة من الصفر، أو أعد إنشاء فيديوهات مرجعية، أو ابدأ من قالب، كل ذلك داخل محادثتك.

**[ثبّت OpenMotion في ChatGPT ←](https://chatgpt.com/plugins/plugins_6a742d13e88481919b42002864b1bb26)**

<a id="start-in-codex"></a>

### التثبيت في وكيلك

ثبّت المهارة الرئيسية (Skill) باستخدام [Skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add nexu-io/openmotion --skill openmotion
```

ثم اطلب من وكيلك: **استخدم OpenMotion للاتصال بـ Cloud MCP، ثم ساعدني في إنشاء فيديو.** تتصل المهارة مباشرةً بنقطة النهاية المستضافة `Streamable HTTP /mcp` عبر OAuth 2.1 دون تثبيت بيئة تشغيل محلية، وتعيد استخدام اتصال يعمل بالفعل. تثبيت المهارة وحده ينسخ التعليمات فقط، ولا يتصل بـ MCP بعد.

انسخ هذه التعليمات إلى وكيلك للاتصال بـ OpenMotion Cloud MCP:

```text
Read https://github.com/nexu-io/openmotion/blob/main/docs/install.md and follow the instructions to connect OpenMotion in the current agent.
```

بعد تفويض OAuth، يفتح الوكيل مكتبة القوالب السحابية، ويعرض ترحيبًا مترجمًا محليًا، ثم ثلاث بطاقات معاينة لمشاريع مختارة عبر تطبيق MCP أصلي، أو مستند HTML مستقل، أو بطاقة DSH، أو نص بديل. تختار كل عملية تهيئة ثلاثة عناصر مختلفة من مجموعة مختارة من أربعة، دون انتظار إعادة تحميل أدوات MCP الأصلية أو جلب أفلام المرجع من مصادر خارجية للمعاينات المضمّنة. عاين بطاقة، ثم اختر **Recreate template**، ثم أرسل ملخصك لبدء الإنشاء. [دليل اتصال Cloud MCP](install.md) · [قواعد رد نجاح التثبيت](install.md#installation-success-reply)

### التثبيت المحلي القديم من المصدر أو npm (اختياري)

يمثّل إعداد Cloud MCP أعلاه مسار الاتصال الافتراضي للوكيل. للنشر المستضاف ذاتيًا انظر [deploy/README.md](../deploy/README.md). تبقى تهيئة المصدر أو stdio المحلية القديمة وتطبيقات npm المنشورة مؤرشفة للاستخدام المحلي الصريح:

```text
Read https://releases.open-design.ai/motion and follow the instructions to install and connect the published npm application in the current agent.
```

[الدليل المؤرشف للتثبيت المحلي من المصدر و npm](templates/legacy-npm-install.md) · [تثبيت npm والتشخيص](npm-installation.md). قد تتأخر إصدارات npm المنشورة عن هذه النسخة.

### شغّل المستودع محليًا

استخدم Git و npm و Node.js 26.11.1:

```sh
git -c filter.lfs.process= -c filter.lfs.smudge= -c filter.lfs.required=false clone --depth 1 --single-branch --branch main https://github.com/nexu-io/openmotion.git
cd openmotion
npm ci
npm run build:studio
npm start
```

افتح عنوان `studioUrl` أو `previewUrl` الذي يطبعه التشغيل عند البدء، ثم اختر **Template library**. يقرأ Studio و MCP القوالب الموجودة في هذه النسخة المحلية. ولربط وكيلك بهذه النسخة نفسها، اتبع [إعداد المصدر وتهيئة MCP](#agent-setup). [حجم الاستنساخ والوسائط الاختيارية](repository-storage.md)


### البدء من مشروع موجود

استورد **ملف ZIP لمشروع HyperFrames** إلى OpenMotion لمواصلة تحرير تكوينه وأصوله المحلية. اضغط مجلد المشروع، ثم افتح **All projects → Import projects**، ثم اختر النسخة المستوردة لتحريرها في Studio أو مع وكيلك. ينشئ الاستيراد نسخة مستقلة، ويشترط بنية مشروع أصلية مدعومة.

[دليل الاستيراد خطوة بخطوة والملفات المطلوبة والتوافق](project-archives.md#import-from-hyperframes)

<a id="agent-wall"></a>

**22 وكيلًا محليًا** · [اختر وكيلك](#choose-agent)

<p align="center"><a href="#choose-agent"><picture><source media="(max-width: 600px)" srcset="readme/agents/local-agents.mobile.png"><img src="readme/agents/local-agents.png" width="100%" alt="WorkBuddy، Codex CLI، Claude Code، OpenCode، Hermes، Antigravity، Gemini CLI، Grok Build، Kimi CLI، Cursor Agent، Qwen Code، Qoder CLI، GitHub Copilot، Pi، Kiro CLI، Kilo، Mistral Vibe، DeepSeek TUI، Reasonix، Aider، Devin، Trae CLI"></picture></a></p>

<a id="showcase"></a> <a id="brand-before-after"></a> <a id="what-can-you-make"></a>
<a id="use-cases-and-remake-examples"></a>

## 🎞️ حالات الاستخدام وأمثلة إعادة الإنشاء

استكشف عروض المنتجات، وأفلام العلامات التجارية، والفيديوهات التي يظهر فيها متحدث، وغير ذلك. تعرض المعاينات أدناه فيديوهات مرجعية.

**[تصفّح مكتبة القوالب الكاملة ←](https://open-design.ai/templates/)** — اعثر على قوالب إضافية، وفيديوهات كاملة، و Motion.md، وتعليمات إعادة الإنشاء.

### إعادة المونتاج والمراجعات بالذكاء الاصطناعي

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/many-possible-futures.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/f4a30a4a3b2dbc5c43df68837bebb284d204a1408394e248d7df339154914917.gif" width="480" alt="بناء قصة من عدة مشاهد"></picture><br>
<strong>OpenAI · بناء قصة من عدة مشاهد</strong><br>
اربط مشاهد مختلفة حول فكرة سردية واحدة، ثم وسّعها إلى مونتاج أشمل.<br>
<a href="https://open-design.ai/templates/many-possible-futures-motion-design/">عرض القالب</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/making-of-window-collage.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/dae76ee380e75eb257be035bda3697981c5cce42b53a0f61da34c46687b52e1d.gif" width="480" alt="إعادة مونتاج كولاج خلف الكواليس"></picture><br>
<strong>Anthropic · إعادة مونتاج كولاج خلف الكواليس</strong><br>
رتّب المقاطع ولقطات الشاشة في تسلسل، مع بقاء العنوان الرئيسي واضحًا فوقها.<br>
<a href="https://open-design.ai/templates/making-of-window-collage-motion-design/">عرض القالب</a>
</td>
</tr>
</table>

### إطلاقات المنتجات والعروض التوضيحية

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/notion-custom-agents.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/b62ffb99195f35396b6ec0b5f8f0abb8552ffd2493a5e982e5e10fd640c44a0f.gif" width="480" alt="عرض المشكلة ثم الحل"></picture><br>
<strong>Notion · عرض المشكلة ثم الحل</strong><br>
انتقل من المهام المزدحمة إلى وكلاء منسّقين، وكيّف التسلسل مع منتجك الخاص.<br>
<a href="https://open-design.ai/templates/notion-custom-agents-motion-design/">عرض القالب</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="https://releases.open-design.ai/open-motion/media/sha256/66bc3f14f916a58800562af5b2c8412b2f554f36a435da950faa39ef4b82da96.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/ecbb5b36bf9997451a02fbf6db8ef9083b93326eb81b5bd1c29b7ca988d008cd.gif" width="480" alt="تحويل الطلب إلى كشف عن منتج"></picture><br>
<strong>OpenAI · تحويل الطلب إلى كشف عن منتج</strong><br>
ابنِ زخمًا بطلبات متداخلة، ثم اكشف التطبيق في لحظة واحدة واضحة.<br>
<a href="https://open-design.ai/templates/demand-becomes-a-desktop-release-motion-design/">عرض القالب</a>
</td>
</tr>
</table>

### أفلام العلامات التجارية والحركة

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/a-world-connected-by-computational-fragments.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/d94806d916b9b7d9325db6901cc36b890ee0e4ff7503bfbd888b2d258b985925.gif" width="480" alt="ربط العوالم بالحركة"></picture><br>
<strong>Kimi · ربط العوالم بالحركة</strong><br>
استخدم شرائط الكود وشرائح الإزاحة والانتقالات لربط سلسلة من مشاهد العلامة التجارية.<br>
<a href="https://open-design.ai/templates/a-world-connected-by-computational-fragments-motion-design/">عرض القالب</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/slack-slack.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/e5f730483a177dad8cebd3f19728d04a590a075691ca2c48544c05c73490a505.gif" width="480" alt="إعادة بناء علامة تجارية"></picture><br>
<strong>Slack · إعادة بناء علامة تجارية</strong><br>
فكّك الشعار إلى أشكال بسيطة، ثم أعد تركيبه بألوانك واسمك.<br>
<a href="https://open-design.ai/templates/slack-slack-motion-design/">عرض القالب</a>
</td>
</tr>
</table>

### الشروحات والدروس

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="https://releases.open-design.ai/open-motion/media/sha256/79e74122a92470f1cfe4ce39552b1eacad81bf316514605fef8d64f0c62eea4b.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/f6372a94259356a96f71ab0be2414f2c793d4fc823a45bfba70ca53dba595f04.gif" width="480" alt="شرح سير عمل مترابط"></picture><br>
<strong>Anthropic · شرح سير عمل مترابط</strong><br>
تتبّع سؤالًا واحدًا عبر البيانات والإجراءات والشرائح، مع بقاء السياق ظاهرًا.<br>
<a href="https://open-design.ai/templates/connected-tools-evidence-chain-motion-design/">عرض القالب</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/an-agent-payment-with-human-approval.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/caf3c5ba8c42668634ed37bfb7bf70b08aff3897eef89cc5b62980c1402532e4.gif" width="480" alt="عرض خطوات الموافقة واحدة تلو الأخرى"></picture><br>
<strong>Stripe · عرض خطوات الموافقة واحدة تلو الأخرى</strong><br>
انقل الطلب نفسه من المحادثة إلى تأكيد الهاتف مع استمرارية بصرية واضحة.<br>
<a href="https://open-design.ai/templates/an-agent-payment-with-human-approval-motion-design/">عرض القالب</a>
</td>
</tr>
</table>

### قصص البيانات والمخططات

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/mathematics-as-evolving-geometry.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/a1044ff2c0fadb69adc1eb9274e40665d7b4f87cd95e951d5dcb0e0d1cbedf1b.gif" width="480" alt="تحويل الأفكار المعقدة إلى مخططات"></picture><br>
<strong>OpenAI · تحويل الأفكار المعقدة إلى مخططات</strong><br>
حوّل مخططًا هندسيًا إلى آخر باستخدام نقاط مشتركة وخطوط رابطة.<br>
<a href="https://open-design.ai/templates/mathematics-as-evolving-geometry-motion-design/">عرض القالب</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="https://releases.open-design.ai/open-motion/media/sha256/be5fc241ac81b90d7e7ded0bf1c90040d2823e6c659420d636722b5935c6e452.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/86184ef3b1da142db2dde7cfda80b69635e5adb9c2f6d0c0b87dc9c3e0bc7cb5.gif" width="480" alt="إظهار النتائج تدريجيًا"></picture><br>
<strong>Anthropic · إظهار النتائج تدريجيًا</strong><br>
انتقل من نظرة عامة إلى النتائج الفردية، ثم اعرض الإجراء المتخذ لكل نتيجة.<br>
<a href="https://open-design.ai/templates/scan-to-suggested-fix-motion-design/">عرض القالب</a>
</td>
</tr>
</table>

### صور الموسيقى والفن

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/controllable-song-composition.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/5e5f90231e7f456d70f002694eae9f3b1605bc06240e98224f719c8e1dcbbfa0.gif" width="480" alt="تصوير أغنية وهي تتشكل"></picture><br>
<strong>ElevenLabs · تصوير أغنية وهي تتشكل</strong><br>
اربط الموجّه والمقاطع الموسيقية والإيقاع بالموجة الصوتية والعمل النهائي.<br>
<a href="https://open-design.ai/templates/controllable-song-composition-motion-design/">عرض القالب</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/live-templates/living-waveform-poster.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/1c892636aac9911c05b6aa44667d1e18c7b8813a47d55d408ba21595020cb121.gif" width="480" alt="تحريك ملصق موسيقي"></picture><br>
<strong>Deezer · تحريك ملصق موسيقي</strong><br>
أبقِ العنوان الرئيسي ثابتًا، بينما تضيف الموجات المتدفقة إيقاعًا حوله.<br>
<a href="https://open-design.ai/templates/living-waveform-poster-motion-design/">عرض القالب</a>
</td>
</tr>
</table>

<a id="creator-video-gallery"></a> <a id="presenter-motion"></a>

### تعديلات الفيديو بالذكاء الاصطناعي لمقدّم أمام الكاميرا

ابنِ قصة واضحة حول متحدث، مع تسميات توضيحية مقروءة، ولقطات للشاشة، وكلمات مفتاحية متحركة. استخدم هذه المراجع لإيجاد أسلوب لتسجيلك الخاص.

<table width="100%">
<tr><th colspan="3" align="left">🎓 التعليم والشرح</th></tr>
<tr>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/careerwithriya.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/7716c7166bf9f098f67845d55872e08f5765eaeb1439eb5760db785fa6d2d41e.gif" width="216" alt="مرجع فيديو لمقدّم: 6 مهارات أساسية لتطوير مسارك المهني"></picture><br>
<strong>6 مهارات أساسية لتطوير مسارك المهني</strong><br>
نقاط مرقّمة + كلمات مفتاحية متحركة<br>
<sub>مرجع · @careerwithriya</sub>
</td>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/dan-martell-tools.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/0d7e7316322a28b6ce9013beaee4208c84b12bbb5565f04fcbc175c72e6aeadc.gif" width="216" alt="مرجع فيديو لمقدّم: ما أفضل أداة ذكاء اصطناعي الآن؟"></picture><br>
<strong>ما أفضل أداة ذكاء اصطناعي الآن؟</strong><br>
مقدّم + بطاقات أدوات عائمة<br>
<sub>مرجع · Dan Martell</sub>
</td>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/harpercarrollai.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/9b4a957dc004efc4f1ddfdfed546ca3ccc6b1a1978c15d0887d0175b84caa39f.gif" width="216" alt="مرجع فيديو لمقدّم: 10 أيام من أساسيات الذكاء الاصطناعي، اليوم 1"></picture><br>
<strong>10 أيام من أساسيات الذكاء الاصطناعي، اليوم 1</strong><br>
درس شخصي + تسميات توضيحية مقروءة<br>
<sub>مرجع · @harpercarrollai</sub>
</td>
</tr>
<tr><th colspan="3" align="left">🖥️ اعرض سير العمل</th></tr>
<tr>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/ali-abdaal-workflow.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/03b9096a894f0572289ec31f9476854e660113852a97b4898c5b88158030b9a8.gif" width="216" alt="مرجع فيديو لمقدّم: 5 أدوات أستخدمها يوميًا"></picture><br>
<strong>5 أدوات أستخدمها يوميًا</strong><br>
قصة من جانب المكتب + لقطات لسير العمل<br>
<sub>مرجع · Ali Abdaal</sub>
</td>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/john-tagudin-capso.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/a8a09b0b4837125c948bcdeff964ae7a9ff971ea0275927d045bc72f81141d72.gif" width="216" alt="مرجع فيديو لمقدّم: عرض أداة مع تعليقات توضيحية"></picture><br>
<strong>عرض أداة مع تعليقات توضيحية</strong><br>
مقدّم + شاشات + تعليقات توضيحية<br>
<sub>مرجع · @john.tagudin</sub>
</td>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/aiwithsachi.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/e04f9c2fdfb1bce2a2f83bbf28bde8765af58c589bb52b904694ff8113d61a7e.gif" width="216" alt="مرجع فيديو لمقدّم: أفضل 5 إضافات تثبّتها في Claude"></picture><br>
<strong>أفضل 5 إضافات تثبّتها في Claude</strong><br>
قائمة منطوقة + لقطات شاشة داعمة<br>
<sub>مرجع · @aiwithsachi</sub>
</td>
</tr>
<tr><th colspan="3" align="left">🎬 اروِ قصة، واعرض منتجًا</th></tr>
<tr>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/khris-sheer-founder.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/0359b48294cb978df976f9ae2ab6ca4644854bee438dca09accc1144c30259bc.gif" width="216" alt="مرجع فيديو لمقدّم: The Founder Experiments، الحلقة 1"></picture><br>
<strong>The Founder Experiments، الحلقة 1</strong><br>
يوميات مؤسس + لقطات يومية<br>
<sub>مرجع · @khris.sheer</sub>
</td>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/ugc-rachelll.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/0b779052281e89a3efc44e5a4b4492e245a12a14c0c5118813e59876419ad5c5.gif" width="216" alt="مرجع فيديو لمقدّم: صانع محتوى بالذكاء الاصطناعي مع منتج"></picture><br>
<strong>صانع محتوى بالذكاء الاصطناعي مع منتج</strong><br>
قصة منتج + دليل + صورة داخل صورة<br>
<sub>مرجع · @ugc.rachelll</sub>
</td>
<td width="33%" valign="top" align="center">
<picture><source media="(prefers-reduced-motion: reduce)" srcset="readme/people/kevinstratvert.jpg"><img src="https://releases.open-design.ai/open-motion/media/sha256/31655004df5561a835eacd093fdd7e2a247b3c5fec0a9074ce59c6d9c9c56291.gif" width="216" alt="مرجع فيديو لمقدّم: توقف عن دفع ثمن 5 أدوات ذكاء اصطناعي"></picture><br>
<strong>توقف عن دفع ثمن 5 أدوات ذكاء اصطناعي</strong><br>
درس تعليمي عن منتج + عرض مباشر<br>
<sub>مرجع · Kevin Stratvert</sub>
</td>
</tr>
</table>

<a id="features"></a>
<a id="why-openmotion"></a>

## ✨ لماذا OpenMotion

<a id="what-is-openmotion"></a> <a id="openmotion-是什么"></a> <a id="video-is-code"></a>

### 1. استوديو فيديو وكيلي متكامل

**أنشئ الفيديو بلغة HTML.** يستخدم OpenMotion لغات HTML و CSS و JavaScript لوصف المشاهد والخطوط والتخطيط والانتقالات والتوقيت. تصبح اللقطات المسجّلة والمقاطع المولّدة والصور والموسيقى والتعليق الصوتي وسائطَ داخل التركيب. يُفتح المشروع نفسه في Studio ويُصيَّر إلى MP4.

![وكيلك المحلي، وحسابات نماذج الوسائط الاختيارية، والموارد الإبداعية تغذي سير عمل يفهم الفيديو المرجعي، ويكتب المشاهد برمجيًا، ويولّد الوسائط الناقصة، ويحرّر ويصيّر ملف MP4 مع مصدر قابل لإعادة الاستخدام.](readme/diagrams/creation-stack.svg)

**اكتب الفيديو، وشاهده، وعدّله، وصيّره.** اطلب من وكيلك استبدال المنتج، أو إحكام المقدمة، أو إضافة مقدّم، أو تغيير التسميات التوضيحية، أو تجربة نهاية أخرى. يعدّل الوكيل مصدر المشروع، وأنت تراجع النتيجة في المحرر المرئي. تستخدم عملاء MCP المحليين أدوات المشروع، بينما تستطيع الوكلاء التي تملك وصولًا إلى الطرفية اتباع المهارات وسير عمل CLI المثبّت. [إعداد الوكيل](#agent-setup) · [دليل التركيب الأصلي](../skills/openmotion-production/references/native.md) · [مثال مشروع HTML](../template-library/product-promo/index.html)

إذا تعذّر الوصول إلى الوسائط السابقة، يُرفض استرجاع الوكيل قبل تغيير المشروع. يعرض المحرر رسالة خطأ قابلة للإغلاق تتضمن مسارات الملفات المتأثرة، ويؤكد أن المشروع الحالي لم يتغير.

<a id="studio-in-use"></a>

<img src="readme/live-product/editor.en.jpg" width="100%" alt="مشروع نموذجي في Studio مع تراكيبه، ومعاينة الفيديو، والخط الزمني للمشاهد، وموجة الصوت.">

راجع فيديوك، ورتّب المقاطع، وصدّر النتيجة من مساحة عمل Studio نفسها.

#### ما الذي يمكنك تغييره في Studio

| في Studio | ما الذي يمكنك فعله اليوم |
| --- | --- |
| **القصة والخط الزمني** | استورد الوسائط ورتّبها، واطلب من الوكيل القص وإعادة الترتيب والمراجعة استنادًا إلى نص أو رموز زمنية مؤكدة |
| **الحركة والتسميات** | أنشئ نصوصًا متحركة، وانتقالات، وتعليقات توضيحية، ومخططات، وتسميات حول محتواك |
| **الوسائط والصوت** | استورد موادك، وولّد الصور والفيديو والموسيقى والتعليق الصوتي (TTS) عبر تكاملات النماذج المدمجة |
| **مراجعة الصور** | ولّد مرشحين بنموذج صور يقبل مرجعًا، واعتمد بديلًا مع الحفاظ على التوقيت والحركة |
| **المعاينة والإصدارات** | راجع في Studio، وعدّل يدويًا أو مع وكيلك، وارجع إلى المشروع للمراجعة التالية |
| **التصدير والمصدر** | صيّر إصدارًا ثابتًا إلى MP4، واحتفظ بملفات HTML و CSS و JavaScript والوسائط |

> “أبقِ لحظة الكشف التي وافقنا عليها. استبدل المشهد الأوسط بتسجيل الشاشة هذا، واشدد المقدمة باستخدام هذه الرموز الزمنية، وأبقِ دعوتنا للإجراء النهائية ثانيتين إضافيتين.”

[المشاريع والإصدارات](project-workspace.md)

<a id="share-an-editable-remake"></a>

#### من مقطع مرجعي إلى إعادة إنشاء قابلة للتحرير

1. **فكّك المرجع.** اختر تسلسلًا، وسجّل ترتيب لقطاته وانتقالاته وإشارات صوته في Motion.md، وحدّد ما تريد استبداله.
2. **أعد بناء اللقطات.** يعيد وكيلك بناء مشاهد HTML باستخدام هوية علامتك التجارية ونصوصك ومرئياتك، ثم يرتبها على خط زمني قابل للتحرير في Studio.
3. **قارن القطع.** شاهد اللحظة نفسها في الأصل وفي إعادة الإنشاء. عدّل التوقيت والحركة والصوت، ثم شغّل التسلسل كاملًا.
4. **صدّر وشارك.** صيّر ملف MP4، واحتفظ بمصدر HTML والوسائط. ولمشاركة مشروع يستطيع الآخرون تكييفه، أدرج Motion.md ومعاينة وأصولًا يمكن إعادة توزيعها. [قائمة مراجعة مساهمة المشروع](../library/ENTRY_TEMPLATE.md)

<a id="bring-your-agent-and-keys"></a>

### 2. مجاني ومفتوح المصدر. استخدم وكيلك المحلي ومفاتيحك الخاصة.

<a id="choose-agent"></a>

**اختر وكيلك.** لدى WorkBuddy و Codex و Claude Code و DeepSeek Harness تعليمات تثبيت خاصة. تفتح الأزرار الأخرى إعداد MCP و CLI المشترك.

<p>
  <a href="#workbuddy-setup"><img src="readme/agents/workbuddy-badge.svg" width="144" height="34" alt="WorkBuddy" /></a>
  <a href="#agent-setup"><img src="readme/agents/codex-badge.svg" width="144" height="34" alt="Codex CLI" /></a>
  <a href="#claude-setup"><img src="readme/agents/claude-code-badge.svg" width="144" height="34" alt="Claude Code" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/opencode-badge.svg" width="144" height="34" alt="OpenCode" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/hermes-badge.svg" width="144" height="34" alt="Hermes" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/antigravity-badge.svg" width="144" height="34" alt="Antigravity" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/gemini-badge.svg" width="144" height="34" alt="Gemini CLI" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/grok-build-badge.svg" width="144" height="34" alt="Grok Build" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/kimi-badge.svg" width="144" height="34" alt="Kimi CLI" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/cursor-badge.svg" width="144" height="34" alt="Cursor Agent" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/qwen-badge.svg" width="144" height="34" alt="Qwen Code" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/qoder-badge.svg" width="144" height="34" alt="Qoder CLI" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/copilot-badge.svg" width="144" height="34" alt="GitHub Copilot" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/pi-badge.svg" width="144" height="34" alt="Pi" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/kiro-badge.svg" width="144" height="34" alt="Kiro CLI" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/kilo-badge.svg" width="144" height="34" alt="Kilo" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/vibe-badge.svg" width="144" height="34" alt="Mistral Vibe" /></a>
  <a href="#deepseek-setup"><img src="readme/agents/deepseek-badge.svg" width="144" height="34" alt="DeepSeek TUI / Harness" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/reasonix-badge.svg" width="144" height="34" alt="Reasonix" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/aider-badge.svg" width="144" height="34" alt="Aider" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/devin-badge.svg" width="144" height="34" alt="Devin" /></a>
  <a href="#local-agent-connection"><img src="readme/agents/trae-badge.svg" width="144" height="34" alt="Trae CLI" /></a>
</p>

| أحضر ما تملكه… | اجعله يعمل مع فيديوك |
| --- | --- |
| **🤖 الوكيل — BYOA** | وصّل وكيلك المحلي الحالي عبر المهارات و MCP، مع وصول CLI حيثما يُدعم. احتفظ بالعميل المفضل لديك وحسابك وسياق عملك. |
| **🔑 المفاتيح — BYOK** | وصّل مفاتيح API لمزوّدي الوسائط المدعومين في Model Settings. اختر نماذج للصور والفيديو والموسيقى و TTS؛ ويمكن للتكاملات المحلية المدعومة للوسائط أن تستخدم تسجيل دخول وكيلك الحالي. |
| **🎨 الهوية والمواد** | أضف شعارك وخطوطك ولقطات شاشتك ولقطات الكاميرا والنص والموسيقى. احتفظ بالهوية والأصول المعتمدة في قسم Brand Kit من Motion.md. |
| **🧩 موارد للبدء** | تصفّح المراجع ومكوّنات الحركة والقوالب والمهارات المجتمعية. اختر اتجاهًا، وأعطِ المصدر أو المرجع لوكيلك، واجعله لك. |

**خط إنشاء OpenMotion مفتوح المصدر بالكامل: المهارات وأدوات المشروع وتكاملات النماذج و Studio والتصيير.** شغّله محليًا، وافحص التنفيذ، ووسّع الأجزاء التي تحتاجها. لا يفرض OpenMotion اشتراكًا في البرمجيات ولا رسومًا على كل تصيير لهذا السير المحلي. ويمكنك العمل بلقطاتك وصورك وصوتك الخاصة دون استدعاء واجهات توليد الوسائط.

تبقى بيانات اعتماد المزوّدين في مساحة عملك، منفصلةً عن مشروع الفيديو. يحتسب وكيلك ومزوّدو الوسائط أي اشتراكات أو استخدام على حساباتك الخاصة. [إعداد الوكيل والتوافق](agent-adapters.md)

<a id="make-your-motion-language-reusable"></a> <a id="motion-design-community"></a>

### 3. أكثر من 300 دليل Motion.md لإعادة إنشاء الفيديو

يقدّم OpenMotion **Motion.md**: تنسيق Markdown لترتيب اللقطات وتوقيتها وانتقالاتها والأصول التي يمكن استبدالها. تجمع المكتبة الإلكترونية فيديوهات المرجع وأدلة حركتها في صفحة التفاصيل نفسها.

يسجّل قسم Brand Kit هويتك وصوتك ومعلومات منتجك المعتمدة، ويمكن لقسم Design أن يشير إلى ملف `DESIGN.md` مستقل لقواعد المرئيات. أبقِ حركة المرجع وإيقاعه، مع جعل النتيجة تحمل طابعك بوضوح.

لمشاركة نظام خاص بصناعة أو بعلامة تجارية، استخدم [مسودة Motion Package v0.2](motion-package-spec.md) و[أداة التأليف](../packages/motion-package/README.md). تجمع الحزمة بين مستندات التصميم والحركة، والمواد، والتبعيات المعلنة، و`SKILL.md` اختياريًا. تعرض الوصفة المرفقة إعدادين مسبقين للمحتوى، أما الاستيراد التلقائي إلى Studio والدقة في التصيير فيبقيان منفصلين عن التحقق من الحزمة.

![Motion.md وسياق العلامة التجارية](readme/diagrams/creative-context.svg)

<a id="resources-to-start-from"></a> <a id="motion-gallery"></a>

#### ابحث عن قالب، ثم اجعله لك

تصفّح حسب **العلامة التجارية المرجعية، وحالة الاستخدام، ونوع الفيديو**، أو ابحث عن فكرة محددة. تجمع صفحة تفاصيل القالب المعاينة، والأسلوب البصري، وملاحظات الإنتاج، وتنزيل Motion.md. اختر **Recreate template** في Studio لنسخ موجّه لوكيلك.

تبدأ المدخلات المرجعية فقط سير عمل لإعادة البناء. وعندما يتوفر مصدر قابل للتحرير، يستطيع وكيلك تكييف المشروع مباشرة.

![ابحث عن قالب، ثم اجعله لك](readme/live-product/library.en.jpg)

[تصفّح مكتبة القوالب](https://open-design.ai/templates/)

<a id="all-in-one-studio"></a> <a id="full-video-creation-stack"></a>

<a id="model-wall"></a>

### 4. توليد متعدد الوسائط: صور وفيديو وموسيقى وكلام

**يجعل BYOK حساباتك متعددة الوسائط جزءًا من سير عمل الفيديو.** أضف مفاتيح المزوّدين المدعومين في **Model Settings**، واختر نماذجك، ثم ولّد الصور والفيديو والموسيقى والكلام عبر **Model Gateway** في Studio. عاين المرشحين واعتمد النتائج داخل المشروع نفسه الذي يحرره وكيلك و Studio. يمكن لمسار الصور المحلي المدعوم أن يعيد استخدام تسجيل دخول وكيلك الحالي.

وصّل fal.ai في **Model Settings** وحدّث الكتالوج للعثور على GPT Image 2.6 و Nano Banana 2.1 و FLUX.3 و Seedance 2.5 و Kling 4.0 و Wan 3.0 و Eleven v4. تظهر الإعدادات المسبقة أدناه أيضًا قبل التحديث.

<p><img src="readme/models/codex.svg" width="133" alt="Codex Image">
<img src="readme/models/nano-banana.svg" width="133" alt="Nano Banana 2">
<img src="readme/models/flux.svg" width="133" alt="FLUX Schnell">
<img src="readme/models/seedance.svg" width="133" alt="Seedance 2.0">
<img src="readme/models/wan.svg" width="133" alt="Wan 2.2">
<img src="readme/models/suno.svg" width="133" alt="Suno v4">
<img src="readme/models/kokoro.svg" width="133" alt="Kokoro"></p>

| ما يحتاجه الفيديو من وسائط | أمثلة من كتالوج النماذج المدمج | أدخله إلى فيلمك |
| --- | --- | --- |
| **🖼️ الصور** | Codex Image؛ Nano Banana 2 عبر Atlas Cloud؛ FLUX Schnell عبر fal.ai | مرئيات العلامة التجارية، وأعمال المشاهد، والصور الداعمة؛ والتحرير القائم على مرجع باستخدام Codex Image أو نموذج صور في حساب OpenDesign يدعم التعديل |
| **🎬 الفيديو** | Seedance 2.0 عبر Atlas Cloud؛ Wan 2.2 عبر fal.ai | لقطات مولّدة و B-roll لدمجها مع لقطاتك وحركتك |
| **🎵 الموسيقى** | Suno v4 عبر Atlas Cloud | مقطع موسيقي يُبنى حول مزاجك وملخصك الإبداعي |
| **🎙️ TTS / التعليق الصوتي** | Kokoro عبر fal.ai | تعليق صوتي من نصك المعتمد، يوضع إلى جانب المرئيات والموسيقى |

> “استخدم قسم Brand Kit في Motion.md الخاص بنا، والنص المعتمد. ولّد عملًا فنيًا للمقدمة، ولقطة فيديو مدرجة، وموسيقى خلفية، وتعليقًا صوتيًا بتقنية TTS. أضف النتائج المختارة إلى المشروع المعاد إنشاؤه، ووازن بين الصوت والمرئيات، ثم اعرض عليّ المونتاج الكامل.”

[كتالوج النماذج](../src/services/model-gateway.ts) · [إعداد المزوّدين ونقاط النهاية](model-gateway.md)

<a id="technical-guide"></a>
<a id="setup-and-technical-documentation"></a>

## 🛠️ الإعداد والتوثيق التقني

عند اختيار الوسائط أو استبدالها، تخضع سير عمل الإنشاء [سياسة الحصول على المواد](../skills/openmotion-production/references/materials.md): أعد استخدام الأصول المرفقة المناسبة، وفضّل المصادر الأصلية للموضوعات المعروفة، وأنشئ مرئيات أصلية أو داعمة عند الحاجة. تظل القيود الصريحة من المستخدم ونطاق كل سير عمل المدعوم سارية.

### التثبيت من المصدر

للتثبيت الذي يقوده الوكيل، استخدم [تعليمات التثبيت أعلاه](#quick-start). وللتشغيل من المصدر، اتبع الخطوات أدناه.

بعد نجاح اتصال الوكيل أو إعداده، افتح مكتبة القوالب في المحادثة الحالية دون إنشاء مشروع. تصفّح وعاين أولًا، ثم اختر **Recreate template** أو **Open and edit** لإنشاء نسخة مستقلة قابلة للتحرير. انظر [قواعد رد نجاح التثبيت السحابي](install.md#installation-success-reply) و[الدليل المؤرشف للمصدر المحلي أو npm](templates/legacy-npm-install.md).

أثناء إنشاء الفيديو وتحريره، تبقى المحادثة خالية من مناطق المعاينة. يعرض OpenMotion استوديو Studio القابل للتحرير عندما يصبح الفيديو النهائي جاهزًا للمعاينة، ثم يعرض [معاينة واحدة للفيديو النهائي](inline-video.md) بعد تصدير MP4 والتحقق منه. تكون الأولوية لتشغيل المضيف الأصلي؛ ويضمّن Codex الفيديو في الرد النهائي. ولا يُستخدم مشغّل تطبيق MCP الاختياري إلا عندما يتعذّر على المضيف معاينة الفيديو، ولا يُستخدم أبدًا إلى جانب معاينة أخرى للتصدير نفسه. ويبقى قبول الإصدار المثبّت على المضيف الأصلي تحققًا منفصلًا.

إذا كانت أدوات MCP مفقودة أو فشل اتصالها، فاستخدم [دليل تشخيص الاتصال والاسترداد](npm-installation.md#missing-mcp-tools-or-a-failed-connection) المثبّت لفحص إعدادات المضيف الفعلية، والتحقق من مساحة العمل الأصلية قبل المتابعة.

استخدم Git و npm و **Node.js 26.11.1**. تحتاج المعاينة والتصدير من المصدر أيضًا إلى Chrome/Chromium و FFmpeg/FFprobe. [إعداد بيئة التشغيل](usage.md)

```sh
git -c filter.lfs.process= -c filter.lfs.smudge= -c filter.lfs.required=false clone --depth 1 --single-branch --branch main https://github.com/nexu-io/openmotion.git
cd openmotion
npm ci
npm run build:studio
npm start
```

لا تُنزَّل فيديوهات المرجع الكاملة وأرشيفات القوالب الاختيارية عبر Git LFS إلا عند الطلب. تبقى صور README المتحركة والقوالب المدمجة متاحة مباشرةً. انظر [حجم الاستنساخ وتنزيل الوسائط الاختيارية](repository-storage.md).

افتح `studioUrl` أو `previewUrl` الذي يطبعه `npm start`، ثم افتح **Template library**. يعيد التشغيل استخدام خدمة متوافقة لمساحة العمل نفسها، أو يختار منفذًا محليًا متاحًا. وتستمر الخدمة في العمل في الخلفية بعد خروج المشغّل.

اختر قالبًا، ثم اختر **Recreate template** لنسخ التعليمات إلى وكيلك. أبقِ المشاريع وبيانات الاعتماد خارج نسخة المصدر؛ إذ يحدد `MOTION_DATA_DIR` مساحة العمل.

تحمّل نسخ المصدر القوالب من `library/templates/catalog/`. يستخدم Studio المحلي و MCP الملفات نفسها؛ ويعيد `openmotion_list_templates` فهرسًا محليًا قابلًا للبحث، ويعيد `openmotion_get_template` محتوى الدليل المحلي ومسارات المصدر المطلقة. تحتفظ الصور والفيديوهات الكبيرة المستوردة بروابط CMS الحالية، ويمكن لوسائط المساهمات الجديدة أن تستخدم Git LFS. تظهر التعديلات المحلية في قراءة الكتالوج التالية.

جذر الإضافة هو نسخة المصدر هذه: يحمّل `.codex-plugin/plugin.json` المجلد `skills/` وملف `.mcp.json`، الذي يشغّل `mcp.ts` في الجذر. ابدأ stdio بالأمر `npm run mcp`، أو استخدم مسارًا مطلقًا في [إعداد MCP اليدوي](#manual-mcp). [سير عمل القالب المحلي](template-repository.md#run-from-a-local-clone).

<a id="agent-setup"></a>

#### أدخلها إلى وكيلك

بالنسبة إلى Codex مع دعم الإضافات، شغّل من نسخة المصدر:

```sh
bash scripts/install-motion.command
```

<a id="workbuddy-setup"></a>

**WorkBuddy** · استورد موصّل OpenMotion في WorkBuddy، أو أضف ملف `mcp.json` الخاص به كخادم MCP مخصص. واطلب من WorkBuddy عرض قوالب الفيديو المتاحة. [إعداد WorkBuddy](agent-adapters.md#workbuddy)

<a id="claude-setup"></a>

**Claude Code** · وصّل نسخة المصدر هذه عبر [إعداد MCP اليدوي](#manual-mcp)، ثم شغّل `/mcp` للتحقق من الاتصال.

<a id="deepseek-setup"></a>

**DeepSeek** · اعمل على مشروع HTML القابل للتحرير من الطرفية في DeepSeek TUI. وبالنسبة إلى DeepSeek Harness، وصّل أدوات MCP الخاصة بـ OpenMotion بإعداد Cordis. [إعداد DeepSeek Harness](agent-adapters.md#deepseek-harness)

يستخدم المثبّت الحزم المبنية محليًا. [حزم الاختبار لـ Windows](test-packages.md)

جرّب قالبًا متاحًا عبر الإنترنت:

> استخدم OpenMotion لإعادة إنشاء القالب الموجود في عنوان صفحة التفاصيل هذا باستخدام هوية علامتي التجارية ونصوصي. أبقِ الحركة والإيقاع، ثم افتح النتيجة القابلة للتحرير في Studio للمراجعة.

ولبدء العمل من فيديو بدلًا من ذلك، أرفق مرجعك واستخدم [ملخص إعادة الإنشاء](#reverse-engineer-a-video). وإذا تعذّر على المضيف فتح Studio بجانب المحادثة، فاستخدم رابط المشروع المحلي المرجَع.

##### المهارات و MCP و CLI

اسم المهارة الرئيسية والإضافة وخادم MCP هو `openmotion`؛ أما الأدوات والمهارات المتخصصة والموارد فتستخدم `openmotion_*` و`openmotion-*` و`openmotion://`. تبقى أسماء الأدوات والموارد القديمة أسماءً بديلة للتوافق، وتُحذف مداخل المهارات المتقاعدة. استخدم أسماء المهارات `openmotion` أو `openmotion-*`، وحدّث اكتشاف المضيف بعد الترقية. انظر [التسمية والتوافق مع التثبيت](npm-installation.md#public-names-and-compatibility).

اكتشف المهارة الرئيسية وسير العمل المتخصص الاختياري من GitHub عبر [Skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add nexu-io/openmotion --list
npx skills add nexu-io/openmotion --skill openmotion-director openmotion-production openmotion-template-to-video openmotion-recreate openmotion-video-to-template
```

يؤدي هذا إلى نسخ التعليمات فقط، ولا يثبّت بيئة التشغيل ولا يسجّل MCP. أبقِ الوثائق المشتركة متاحة، ووصّل التطبيق بشكل منفصل، أو استخدم المثبّت المحلي المتكامل أعلاه.

| المهارة | تُستخدم في |
| --- | --- |
| [openmotion](https://github.com/nexu-io/openmotion/blob/main/skills/openmotion/SKILL.md) | الإعداد والاستخدام الأول واختيار سير عمل الفيديو المناسب |
| [openmotion-recreate](../skills/openmotion-recreate/SKILL.md) | إعادة بناء فيديو مرجعي ومقارنة النتيجة |
| [openmotion-template-to-video](../skills/openmotion-template-to-video/SKILL.md) | تكييف قالب قابل للتحرير موجود |
| [openmotion-director](../skills/openmotion-director/SKILL.md) | الأفلام الأصلية، والسرد، والحركة، والصوت، والمراجعة الإبداعية |
| [openmotion-video-to-template](../skills/openmotion-video-to-template/SKILL.md) | إنتاج قالب محمول وقابل لإعادة الاستخدام |
| [openmotion-production](../skills/openmotion-production/SKILL.md) | التعديلات المحددة، والمعاينة، والفحوصات، واستكشاف الأخطاء، والتصدير |

<a id="local-agent-connection"></a>

**ربط وكيل محلي** · اتبع دليل التثبيت الخاص بالعميل لديك. استخدم الإعداد أدناه في العملاء الذين يدعمون MCP المحلي عبر stdio. وفي وكيل يعمل عبر الطرفية، افتح مجلد المشروع واستخدم [CLI المحرك المحلي](../skills/openmotion-production/references/native.md) لمعاينة مشاهد HTML وتصييرها. أما بالنسبة إلى تطبيق npm المنشور، فشغّل `openmotion setup --host <agent-name>` (مثلًا `opencode`)؛ فيثبّت الإعداد التطبيق والمهارات، ويعيد مدخل المشغّل الدقيق لإضافته. [وكلاء محليون آخرون](npm-installation.md#other-local-agents)

<a id="manual-mcp"></a>

```json
{
  "mcpServers": {
    "openmotion": {
      "command": "/absolute/path/to/node",
      "args": ["--experimental-strip-types", "/absolute/openmotion/mcp.ts"],
      "env": { "MOTION_DATA_DIR": "/absolute/openmotion-data" }
    }
  }
}
```

تغطي **أسماء MCP العامة الثلاثة والعشرون (وتشمل اسم توافق واحدًا للأصول، وكتالوج OpenGame للقراءة فقط `opendesign_catalog`، وأربع أدوات لـ Design Studio HTML)** اكتشاف القوالب وتفاصيلها، واكتشاف المهارات وقراءتها، وإنشاء المشاريع وقراءتها، والتحرير والمعاينة، واستيراد الوسائط وتوليدها عبر BYOK، وإصدارات الأصول القابلة لإعادة الاستخدام، وإدارة المشاريع ومشاركتها بصيغة ZIP، والتصدير، واستعادة الإصدارات، والإلغاء، ومشاريع Design Studio HTML والتعليقات والعودة إلى Open Design، إضافةً إلى كتالوج قوالب OpenGame والبحث المجاني عن الأصول. وتتوفر أدلة سير العمل والمحرك المشتركة عبر موارد MCP. [عقد الأدوات](mcp-phase1-tools.md)

ابحث عن قالب باستخدام `openmotion_list_templates`، ثم افحصه باستخدام `openmotion_get_template`، ثم أنشئ نسخة قابلة للتحرير باستخدام `openmotion_create_project`. [كتالوج القوالب](template-catalog.md)

شغّل `npm start` للتطبيق، و`npm run mcp` لـ stdio. يمكن للوكلاء القادرين على الطرفية الفحص والتصيير باستخدام CLI المحرك المثبّت الذي يعيده وقت التشغيل؛ وتحتفظ التعديلات المُدارة بفحوصات مراجعة المشروع. [التأليف الأصلي](../skills/openmotion-production/references/native.md)

<a id="product-tour"></a> <a id="产品界面"></a> <a id="connect-your-agent"></a> <a id="use-from-your-agent"></a> <a id="从-agent-接入"></a> <a id="your-agent-your-studio"></a>

<a id="reverse-engineer-a-video"></a>

### من مرجع إلى مشروع قابل للتحرير

| ادرس المرجع | أعِد البناء لقصتك |
| --- | --- |
| **الجذب والسرد** — ما يظهر أولًا، وما يليه، وما الذي يستحق الكشف | وعدك، وحقائق منتجك، ودعوتك للإجراء |
| **بنية اللقطات** — التأطير، وحركة الكاميرا، والطبقات، والتسلسل البصري | واجهتك، ولقطاتك، وشعارك، وصورك الداعمة |
| **الحركة والإيقاع** — الدخول، والانتقالات، ومنحنيات التسارع والتباطؤ، ومدد القراءة | نية الحركة نفسها، معدّلةً لتناسب محتواك |
| **الخطوط والهوية** — التدرّج الطباعي، واللون، والتكوين | خطوطك وألوانك وكلماتك، مسجّلةً في قسم Brand Kit من Motion.md |
| **الصوت والإيقاع** — توقيت الكلام، ومؤشرات الموسيقى، والتأكيد | صوتك، والموسيقى التي توفرها، وتوجيه الصوت |

أرفق المقطع والرموز الزمنية إذا لم يستطع وكيلك فتح الرابط الاجتماعي. ابدأ من المرجع باستخدام [سير عمل إعادة الإنشاء](../skills/openmotion-recreate/SKILL.md)، أو استخدم [سير عمل القالب](../skills/openmotion-template-to-video/SKILL.md) إذا كان لديك مصدر قابل للتحرير.

```text
Use OpenMotion to reverse-engineer the attached reference for our brand.

Study: the opening hook, shot order, typography, transitions and sound cues.
Keep: the product reveal and camera rhythm in the selected segment.
Replace: the logo, UI, claims, copy and end card with our supplied materials.
Generate: missing images, video, background music and TTS narration using
our configured models, following our brand and approved script.

Build an editable project. Open it in Studio and compare matching moments
with the reference. Explain any remaining differences. After review,
export an MP4 and retain the source for the next edit.
```

<a id="ai-video-editing"></a> <a id="keep-editing-after-the-remake"></a>

<a id="review-the-template-and-its-motionmd"></a>

#### أرسل القالب إلى وكيلك

1. شاهد فيديو المرجع. وسّع **Visual style** أو **Production notes** للتفاصيل، أو اختر **Download motion.md** لحفظ الدليل.
2. اختر **Show instruction** لقراءة الموجّه، ثم **Recreate template** لنسخه. الصقه في وكيلك مع هوية علامتك التجارية والملخص الإبداعي.
3. افتح المشروع الذي ينشئه وكيلك في Studio للتحرير والتصدير.

![معاينة القالب بجانب التعليمات الموسّعة وزر Recreate template، مع تأكيد بأن التعليمات نُسخت.](readme/live-product/remix.en.jpg)

<a id="open-projects-reusable-knowledge"></a> <a id="developer-architecture"></a>

### بنية النظام

يؤدي تحرير الخط الزمني في Studio، وطلب تغيير لقطة من وكيلك، إلى تحديث مشروع HTML نفسه. تدير الخدمة المحلية المكتوبة بـ TypeScript الوسائط والمراجعات. ويصدّر محرك التصيير المعتمد على المتصفح الإصدار المختار إلى MP4.

#### كيف تعمل الوحدات معًا

![يتصل الوكيل المحلي بتسع أدوات مشروع عبر MCP، وبـ Studio عبر HTTP المحلي. يدير التطبيق المراجعات والأصول ومهام التصدير؛ ويزوّد Model Gateway المشروع القابل للتحرير بالوسائط، ويصدّر المصيّر إصدار المشروع المختار ويتحقق منه.](https://releases.open-design.ai/open-motion/media/sha256/3e93e9896c3dbb930ab5492c12fdca48db226eddf881601b75400ca4011e01f0.png)

تتضمن التعديلات التي تتم عبر أدوات المشروع فحص مراجعة، حتى لا يكتب طلب قديم فوق عمل أحدث. تدخل الوسائط المولّدة إلى المشروع عند اختيارها. ويستخدم كل تصدير الإصدار المحفوظ عند بدء المهمة. يتحقق المصدّر من مواصفات الملف، ويمكنك تشغيل المونتاج لمراجعة الصورة والصوت والتوقيت.

<details>
<summary>اقرأ البنية الكاملة وخارطة الطريق كنص</summary>

```text
CREATIVE INPUT
Reference video + brand kit + script + media
                            |
                            v
COMMUNITY KNOWLEDGE
Motion.md + BRANDKIT.md + Skills + templates + components
                            |
              +-------------+------------------+
              v                                v
BYOA: YOUR LOCAL AGENT                OPENMOTION STUDIO
DeepSeek Harness / Codex /            React 19 + TypeScript + Vite
Claude Code / other local hosts       Tailwind CSS + Zustand
Skills + host analysis tools         CodeMirror + Dockview
              |                      media / preview / timeline
              | stdio MCP                      | local HTTP
              | 9 public project tools         |
              +------------------+-------------+
                                 v
LOCAL APPLICATION                 Node.js + TypeScript + node:http
Sessions / project files / assets / revisions / export jobs
              |                                  |
              v                                  v
BYOK: MODEL GATEWAY                   VIDEO AS CODE
Your keys / accounts / model routing  HTML scenes + media + Studio data
Discovery / generation jobs           HTML + CSS + JavaScript + GSAP
              |                                  ^
              v                                  |
MODEL ADAPTERS                                   |
Codex Image / Atlas Cloud / fal.ai               |
Images / Video / Music / TTS                     |
              |                                  |
              v                                  |
Generated candidates -> preview / select -> adopt into the project
                                                 |
                                                 v
RENDER AND VERIFY
Selected project version -> HTML render engine + Chromium -> FFmpeg / FFprobe
                                                 |
                                                 v
DELIVERY TODAY
MP4 + editable source + media + version and export evidence
                                                 |
                          .----------------------'
                          v
COMING: PUBLISH TO EVERY PLATFORM
Platform connectors -> release review -> scheduling -> performance feedback
                          |
                          v
COMING: KNOWLEDGE FEEDBACK
Version-linked outcomes -> team memory / RAG -> evaluated Skill improvements
```

</details>

يربط BYOA الوكيل المحلي الحالي لديك؛ وتدعم مساحة الأصول التوليد المباشر للنماذج والوسائط القابلة لإعادة الاستخدام. ويربط BYOK حسابات النماذج المدعومة لديك. يدير Studio والخدمة المحلية العمل القابل للتحرير، بينما تبقى بيانات اعتماد المزوّدين خارج ملفات المشروع. تتكون واجهة MCP العامة للمرحلة الأولى من **ثمانية عشر اسمًا: تسع أدوات مشروع، وأداتان لكتالوج القوالب، وأداتان لمكتبة المهارات، وأداة لأرشيف المشروع، وأداة لإدارة المشروع، وأداة واحدة لاستخدام وسائط BYOK، واسمان لقدرة الأصول نفسها في مساحة العمل**. اضبط مفاتيح المزوّدين في Studio، ثم استخدم `openmotion_media_use` لاكتشاف النماذج وتوليد الوسائط عبر خدمة Gateway المحلية. واستخدم `openmotion_assets_use` (ويبقى `openmotion_assets` متوافقًا) لرفع الأصول المعاد استخدامها أو فحصها أو توليدها، والاحتفاظ بإصداراتها، واستيراد إصدار مختار إلى فيلم. [دليل مكتبة الأصول](assets.md). تبقى المفاتيح داخل الخدمة، ولا يتضمن عقد MCP العام النشر.

#### المكدّس وخريطة المصدر

| الطبقة | التقنية | ابدأ القراءة من |
| --- | --- | --- |
| **Studio وواجهة المحرر** | React 19 و TypeScript 5.9 و Vite 6 و Tailwind CSS 4 و Zustand و CodeMirror و Dockview | [مصدر Studio](../studio/src/) · [تطبيق الحركة](../studio/src/motion/MotionApp.tsx) · [تطوير المحرر](editor-fork.md) |
| **بيئة تشغيل التطبيق** | Node.js 26.11.1 في CI، و HTTP أصلي، وتنفيذ TypeScript، وملفات محلية و JSON | [server.ts](../server.ts) · [خدمة مساحة العمل](../src/services/workspace-service.ts) · [بنية الجلسات](session-architecture.md) |
| **تكامل الوكلاء** | MCP محلي عبر stdio، وخمس مهارات أساسية، ومحوّلات مضيف مولّدة | [MCP HTTP](../src/mcp/http-transport.ts) · [موزّع الأدوات](../src/mcp/tool-dispatcher.ts) · [توليد المحوّلات](../scripts/export-adapters.ts) |
| **التوليد متعدد الوسائط** | محوّل وسائط Codex، وتنبؤات Atlas Cloud، وتكامل قائمة انتظار fal.ai، ومهام توليد محفوظة | [خدمة Gateway](../src/services/model-gateway.ts) · [محوّلات المزوّدين](../src/services/opendesign-adapter.ts) · [كتالوج النماذج](../src/services/model-gateway.ts) |
| **التركيب والحركة** | HTML/CSS/JS و GSAP ومحرك تركيب مثبّت، وخط زمني أصلي وسجل تاريخي | [تكامل المحرك](../hyperframes.ts) · [مصدر القوالب](../template-library/) · [سجل الإصدارات](../src/services/version-history-service.ts) |
| **التصيير والوسائط** | Chromium و Puppeteer Core و FFmpeg و FFprobe | [خدمة التصيير](../server.ts) · [أداة التحقق من التصدير](../scripts/verify-export.ts) · [قفل بيئة التشغيل الأصلية](../scripts/runtime-lock.json) |
| **المعرفة الإبداعية** | Markdown وحزم المصدر والإعدادات المسبقة وأدلة المقارنة | [Motion.md](motion-md.md) · [المهارات الأساسية](../skills/) · [المكتبة المجتمعية](../library/README.md) |
| **سجل الإصدارات** | أوصاف الإصدارات المستقرة وسجلات الإصدارات المنشورة | [سجل التغييرات](https://github.com/nexu-io/openmotion/blob/main/CHANGELOG.md) · [GitHub Releases](https://github.com/nexu-io/openmotion/releases) |
| **التحقق والتغليف** | مشغّل اختبارات Node، و Vitest، وفحوصات Studio، وملفات قفل npm، وقوائم توزيع صريحة | [الاختبارات](../tests/) · [اختبارات Studio](../studio/tests/) · [CI](../.github/workflows/ci.yml) · [بناء الحاوية](../deploy/Dockerfile) |
| **النشر والتعلّم — قريبًا** | محوّلات المنصات، والجدولة، والتغذية الراجعة المرتبطة بالإصدارات، والاسترجاع؛ ما زال التنفيذ قيد التصميم | [رؤية Studio](product/studio-vision.md) |

تُثبَّت الإصدارات في [package.json](../package.json) و[package-lock.json](../package-lock.json) و[قفل التشغيل](../scripts/runtime-lock.json). تحتفظ النماذج والمكتبات الخارجية بشروطها الخاصة، أما التطبيق فمرخّص بـ Apache-2.0.

#### اختر طبقة وساهم معنا

| إذا كنت تعمل على… | مساهمة مفيدة | نقطة الدخول |
| --- | --- | --- |
| **الواجهة الأمامية والتفاعل** | حسّن تحرير الخط الزمني، وعناصر التحكم في توليد الوسائط، وإمكانية الوصول، وسلوك المعاينة | [Studio](../studio/src/) · [مولّد الوسائط](../studio/src/motion/MediaGenerator.tsx) |
| **الذكاء الاصطناعي وبنية النماذج** | أضف محوّل مزوّد أو إعدادًا مسبقًا للنموذج باستخدام تدفق الوظائف والوسائط المشترك | [تصميم Gateway](product/media-generation-design.md) · [محوّلات المزوّدين](../src/services/opendesign-adapter.ts) |
| **الوكلاء وأدوات المطوّرين** | حسّن محوّل مضيف، أو مهارة، أو دليل موارد، أو سير عمل أدوات المشروع | [محوّلات الوكلاء](agent-adapters.md) · [عقد MCP](mcp-phase1-tools.md) |
| **الحركة والبرمجة الإبداعية** | شارك مكوّنًا، أو قالبًا أصليًا، أو حزمة Motion.md مع إعادة إنشاء فعلية | [المكوّنات](../library/components/README.md) · [قائمة مراجعة المدخلات](../library/ENTRY_TEMPLATE.md) |
| **الفيديو والتصيير** | حسّن موثوقية التصدير، ومعالجة الوسائط، والتحقق القابل للتكرار | [ملاحظات المحرك](hyperframes.md) · [أداة التحقق من التصدير](../scripts/verify-export.ts) |
| **النشر على المنصات الاجتماعية** | ساعد في تصميم طبقة الموصّلات القادمة: الوصول إلى الحسابات، ومراجعة الإصدار، والجدولة، وربط الإصدارات | [توجّه النشر](product/studio-vision.md) · [ناقش اقتراحًا](https://github.com/nexu-io/openmotion/issues) |

ابدأ بـ [الإعداد المحلي](#quick-start)، واختر طبقة واحدة، واتبع [CONTRIBUTING.md](../CONTRIBUTING.md) و[AGENTS.md](../AGENTS.md). أبقِ مشاريع المستخدمين وبيانات الاعتماد خارج نسخة المصدر، واحفظ إصدارات الاعتماديات وتراخيص المصدر الأصلي.

[بنية المنتج](product/architecture.md) · [تطوير Studio](../studio/README.md) · [Model Gateway](model-gateway.md) · [دليل المساهمة](../CONTRIBUTING.md)

<a id="one-video-more-places-to-share"></a> <a id="publish-to-every-platform"></a>

<a id="super-motion-video-agent"></a> <a id="status--roadmap"></a> <a id="当前状态与路线图"></a> <a id="roadmap"></a>

### إصدارات المنصات والنشر

أنشئ تركيبًا منفصلًا لكل نسبة عرض إلى ارتفاع، وراجع المونتاج في Studio، وصدّر ملف MP4 للرفع اليدوي.

| الإصدار المطلوب | ما الذي يجب تكييفه |
| --- | --- |
| **مقطع عمودي قصير** — لوجهات مثل Reels و Shorts و TikTok و Xiaohongshu | المقدمة، والخط الكبير المقروء، والتأطير، وموضع التسميات |
| **فيلم أفقي** — لصفحة منتج، أو إطلاق، أو فيديو YouTube | تفاصيل الواجهة، وتركيبات أوسع، ووقت كافٍ للشرح |
| **مقطع مربع للخلاصة** — لحملة اجتماعية | تركيب مضغوط، وعنوان رئيسي، ورسالة ختامية واضحة |

التوصيل بالقنوات، والنشر المجدول، والتغذية الراجعة عن الأداء مخطط لها ولم تُنفَّذ بعد.

#### خارطة Studio وتصوّر التعاون

| المجال | المتاح اليوم | الاتجاه |
| --- | --- | --- |
| **إعادة الإنشاء والتحرير** | إعادة بناء المرجع بقيادة الوكيل، وتكييف القوالب، ومشاريع قابلة للتحرير، وتصدير MP4 | حالات إعادة إنشاء أكثر مع مقارنات قابلة للتكرار |
| **العلامة التجارية والمعرفة** | Motion.md مع قسم Brand Kit، والمهارات، وحزم المصدر | ذاكرة شخصية أو للفريق، و RAG، وتحسينات للمهارات تُقاس بالتقييم |
| **الأشخاص والوكلاء** | تسليم بين الوكلاء على المشروع المحلي نفسه | تعليقات على الخط الزمني، ومراجعة مشتركة، وتحرير تعاوني |
| **الإنشاء متعدد الوسائط** | تكاملات مدمجة للصور والفيديو والموسيقى و TTS؛ والتوليد، واختيار المرشحين، واعتمادهم في الخط الزمني | بحث متكامل عبر اللقطات والصور والأصوات والموسيقى وخدمات الشخصيات الافتراضية (Avatar) |
| **النشر على كل المنصات — قريبًا** | نسخ بنِسب عرض محددة، وتسليم MP4 | موصّلات المنصات، ومراجعة الإصدار، والجدولة، وإعادة التأطير التلقائي، والإعدادات المسبقة للشبكات الاجتماعية |
| **التغذية الراجعة** | المراجعة البشرية وإصدارات المشروع المحفوظة | بيانات الأداء المرتبطة بالإصدارات، ومهام الإنتاج المتكررة |

![مفهوم مولَّد لأشخاص ووكلاء يراجعون خطًا زمنيًا مشتركًا؛ تجربة التعاون مخطط لها.](https://releases.open-design.ai/open-motion/media/sha256/a5efa5be51936f33ecc7ef4241ce2602ebf4e7efcc8ce30e0dac5a8bd2b34957.png)

*معاينة توضيحية للتعاون المخطط له. لم يُعلن عن موعد للإصدار.* [رؤية Studio](product/studio-vision.md) · [المعرفة والتغذية الراجعة](product/studio-vision.md#knowledge-and-feedback)

<a id="社区共建"></a> <a id="community"></a>

## 🤝 شارك الفيديو، وشارك كيف صنعته

شارك إعادة إنشاء، أو قالبًا قابلًا لإعادة الاستخدام، أو Motion.md يلتقط إيقاع فيلم. أدرج المرجع ومشروعك القابل للتحرير، حتى يتمكن صانع محتوى آخر من تجربة المونتاج نفسه بلقطاته الخاصة.

| المساهمة | ما يجب إرفاقه |
| --- | --- |
| **إعادة إنشاء** | المرجع وصانعه، وملخصك، والمشروع القابل للتحرير، والمعاينة، والمقارنة، والفروق المتبقية |
| **قالب أو مكوّن** | المصدر العامل، والخيارات القابلة للتحرير، والأصول، والمعاينة، والإسناد |
| **مهارة أو نظام تصميم** | الطريقة، وقواعد ما يُحفظ وما يُغيّر، ومثال لما شغّلته فعلًا |
| **محتوى Brand Kit لـ Motion.md** | الهوية، ومعلومات المنتج الدقيقة، والأصول المعتمدة ضمن المواصفة الإبداعية |
| **دعم الوكلاء أو تحسينات المحرر** | تغيير مركّز مع تحقق قابل للتكرار |

[قائمة مراجعة مدخلات المكتبة](../library/ENTRY_TEMPLATE.md) · [ساهم](../CONTRIBUTING.md) · [أبلغ عن مشكلة](https://github.com/nexu-io/openmotion/issues) · [المساهمون](https://github.com/nexu-io/openmotion/graphs/contributors) · [حزمة الإعلام](media-kit.md)

أُعيدت تسمية هذا المستودع من `nexu-io/html-anything` إلى [`nexu-io/openmotion`](https://github.com/nexu-io/openmotion).

[موقع OpenMotion](https://open-design.ai/motion/) · [OpenDesign Go](https://go.open-design.ai/?utm_source=github&utm_medium=referral&utm_campaign=openmotion&utm_content=readme_en) · [Discord](https://discord.com/invite/M7NnHS9gNa) · [Feishu](https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=b6cs46dc-acb2-48ed-941d-c45642ead841) · [X @OpenDesignDevs](https://x.com/OpenDesignDevs) · [X @OpenDesignHQ](https://x.com/OpenDesignHQ) · [YouTube](https://www.youtube.com/channel/UChtshixMhvtgBWzoD9R_Qfg)

[**أضف نجمة إلى OpenMotion على GitHub**](https://github.com/nexu-io/openmotion)

[![ابقَ معنا · أضف نجمة إلى OpenMotion](https://releases.open-design.ai/open-motion/media/sha256/eb32b6cd4736cbbf42a537af24ed1ab8745192efcd7f3f69ffd5f2d569fe1607.gif)](https://github.com/nexu-io/openmotion)

<a id="acknowledgements"></a>

### شكر وإقرارات (Acknowledgements)

تأتي معاينات القوالب من الكتالوج المتصل الحالي. تحدد صفحات التفاصيل العلامة التجارية المرجعية، و[مصادر المعاينات وقيم التجزئة](readme/live-templates/manifest.json) تسجّل الأصول المستخدمة هنا. [علامات الوكلاء والنماذج](readme/models/README.md)

يُرخَّص OpenMotion بموجب [Apache-2.0](../LICENSE). يحتفظ الكود والقوالب والوسائط والخطوط التابعة للجهات الأخرى بتراخيصها وإسنادها الخاص.

| المصدر | الصلة |
| --- | --- |
| [OpenDesign](https://github.com/nexu-io/open-design) | يطوّر OpenMotion ويوفّر أسس واجهته، وبنية موارده، وتوجيه علامته، وقوالب HTML للتصميم وأنظمة التصميم والمهارات وأدلة الحرفة وملفات المهام حسب السيناريو، جميعها بترخيص Apache-2.0؛ [نظام التصميم](design-system.md)، و[إشعارات مكتبة التصميم](../library/design/NOTICE.md)، و[عرض الحركة](https://open-design.ai/motion/) |
| [Hyperframes](https://github.com/heygen-com/hyperframes) | أسس تركيب HTML إلى فيديو، و Studio، والتصيير، مثبّتة على الإصدار 0.9.7؛ ومراجع المبدعين، وعروض التكييف الخارجية، ومصدر المكوّنات؛ [ملاحظات المحرك](hyperframes.md)، و[إشعارات القوالب](../template-library/NOTICE.md)، و[أصل الكتالوج](template-catalog.md) |
| [MotionGit](https://motiongit.com/) / adunext | مصدر Kinetic Tech مُعبَّأ باسم Presenter Tech؛ [الترخيص والإسناد](../library/templates/presenter-tech/NOTICE.md) |
| [Hypit](https://github.com/hypit-ai/hypit) | إلهام لاستنساخ الفيديوهات الرائجة بقيادة الوكلاء ونسخها القابلة للتحرير؛ لم تُستورد أي بيئة تشغيل من هنا |
| [rea-video](https://github.com/JuneYaooo/rea-video) | تحليل مرجعي ودراسات حالة لـ[فك التغليف بلقطات حية](https://github.com/JuneYaooo/rea-video/blob/main/docs/cases/unboxing/report_en.md) و[الشخصيات والكود وتسجيلات الشاشة](https://github.com/JuneYaooo/rea-video/blob/main/docs/cases/dual_role/report_en.md)؛ [إسناد العرض](readme/brand-showcase/README.md)، ولم تُستورد أي بيئة تشغيل من هنا |
| [OpenAI · Codex Originals](https://openai.com/codex-originals/) | إلهام خارجي لأفلام العلامات التجارية؛ صورة الحملة الرسمية ورابط المشاهدة الخارجي |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) / [نموذج Super-agent الأولي](https://github.com/deepseek-ai/dsh-superagent-prototype) | إلهام لتوسيع قدرات الوكلاء ومتابعة المهام؛ النموذج الأولي منفصل عن بيئة تشغيل OpenMotion الحالية |
| Claude Motion / CapCut / [ChatCut](https://chatcut.io/docs/what-is-chatcut) / [OpenChatCut](https://github.com/0xsline/OpenChatCut) | مراجع منتجات للإنشاء بقيادة الوكلاء، والتحرير السهل بالذكاء الاصطناعي، والمراجعة المستمرة |
| [OpusClip](https://www.opus.pro/calendar) | مرجع منتج للتوزيع و[الجدولة الخارجية](https://www.opus.pro/tools/instagram-reels-scheduler)؛ لا يوجد موصّل مدمج |
| [GSAP](https://github.com/greensock/GSAP) / [FFmpeg](https://ffmpeg.org/) | اعتماديات الحركة والوسائط، مع الاحتفاظ بإصداراتها في [package.json](../package.json) و[قفل التشغيل](../scripts/runtime-lock.json) |

[مصادر الأصول](readme/ASSETS.md) · [أغلفة صفحة المهارات](readme/ASSETS.md#skills-page-covers) · [مصادر العرض الإضافية](readme/brand-showcase/README.md) · [إشعارات الخطوط](../web/design-system/fonts/NOTICES.txt) · [ترخيص Studio](../studio/LICENSE)

التطبيق السابق HTML Anything محفوظ على [فرع `legacy`](https://github.com/nexu-io/openmotion/tree/legacy). انظر [دليل ترحيل المستودع](repository-migration.md) للفرع النشط وحدود التوزيع.

## تاريخ النجوم (Star History)

<a href="https://www.star-history.com/?repos=nexu-io%2Fopenmotion&amp;type=date">
  <picture>
    <source media="screen" srcset="https://raw.githubusercontent.com/nexu-io/openmotion/readme-charts/star-history.svg">
    <img alt="تاريخ نجوم OpenMotion على GitHub، يُحدَّث يوميًا" src="readme/star-history.svg">
  </picture>
</a>

[لقطة غير متصلة](readme/star-history.svg)


</div>
