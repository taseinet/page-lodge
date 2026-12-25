// 中文原文用于缺少译文时的回退。用户输入只作为参数，不参与翻译。
(() => {
  'use strict';
  const languageNames={'zh-CN':'简体中文',ja:'日本語',en:'English'};
  const messages=new Map();
  const register=entries=>Object.entries(entries).forEach(([key,pair])=>messages.set(key,pair));
  const read=(key,allowed,initial)=>{
    try{
      const value=localStorage.getItem(key);
      if(allowed.includes(value))return value;
    }catch{}
    return initial;
  };
  const languages=Object.keys(languageNames),themes=['light','dark','system'],motions=['still','lake','row'];
  const prefix='pagelodge.local.';
  let locale=read(prefix+'language',languages,'zh-CN');
  let theme=read(prefix+'theme',themes,'light');
  let motion=read(prefix+'motion',motions,'still');
  const media=matchMedia('(prefers-color-scheme: dark)');
  const root=document.documentElement;
  // 收藏小窗在首帧就隐藏书签页，避免等待模块和本机库时闪过主界面。
  if(location.search.startsWith('?collect=') && globalThis.chrome?.contextMenus)root.classList.add('collecting');
  function apply(){
    root.lang=locale;
    root.dataset.theme=theme==='system'?(media.matches?'dark':'light'):theme;
  }
  function setPreference(name,value){
    if(name==='language'&&languages.includes(value))locale=value;
    else if(name==='theme'&&themes.includes(value))theme=value;
    else if(name==='motion'&&motions.includes(value))motion=value;
    else return false;
    apply();
    try{localStorage.setItem(prefix+name,value);return true}catch{return false}
  }
  media.addEventListener('change',()=>{if(theme==='system')apply()});
  apply();
  function translate(lang,key,...values){
    const message=messages.get(key)?.[languages.indexOf(lang)-1]??key;
    return message.replace(/\{(\d+)\}/g,(_,index)=>values[index]??'');
  }
  window.PageLodgeI18n={
    get locale(){return locale},get theme(){return theme},languageNames,register,setPreference,
    savedLanguage:()=>read(prefix+'language',languages,'zh-CN'),
    get motion(){return motion},
    onMotionChange(update){
      window.addEventListener('storage',event=>{
        if(event.key!==null&&event.key!==prefix+'motion')return;
        motion=read(prefix+'motion',motions,'still');
        update(motion);
      });
    },
    t:(key,...values)=>translate(locale,key,...values),translate
  };
  // 每组译文依次为日文和英文。
  register({
    "书签": ["ブックマーク","Bookmarks"],
    "分类": ["カテゴリ","Category"],
    "分类名称": ["カテゴリ名","Category name"],
    "书签名称": ["ブックマーク名","Bookmark name"],
    "保存": ["保存","Save"],
    "取消": ["キャンセル","Cancel"],
    "关闭": ["閉じる","Close"],
    "撤销": ["元に戻す","Undo"],
    "已撤销": ["元に戻しました","Undone"],
    "删除": ["削除","Delete"],
    "设置": ["設定","Settings"],
    "外观": ["外観","Appearance"],
    "浅色": ["ライト","Light"],
    "深色": ["ダーク","Dark"],
    "跟随系统": ["システムに合わせる","System"],
    "界面语言": ["表示言語","Language"],
    "返回书签": ["ブックマークに戻る","Back to bookmarks"],
    "搜索书签、网址和分类": ["名前・URL・カテゴリを検索","Search by name, URL or category"],
    "可按名称、网址、分类或完整备注搜索": ["名前・URL・カテゴリ・メモの全文から検索できます","Search names, URLs, categories and the full text of notes"],
    "筛选书签": ["ブックマークを絞り込む","Filter bookmarks"],
    '要在其他电脑上使用这些书签吗？': ['別のパソコンでもブックマークを使いますか？', 'Want to use your bookmarks on another computer?'],
    '默认只保存在本机，以后也能在设置中开启同步。': ['最初はこの端末だけに保存します。同期は後から設定で有効にできます。', 'Bookmarks stay on this device by default. You can turn on sync later in Settings.'],
    '仅在本机使用': ['この端末だけで使う', 'Use on this device only'],
    '连接 Google': ['Google に接続', 'Connect Google'],
    '确认同步范围后，页栈才会把所选书签保存到你的 Google 表格。': ["同期範囲を確認してから、選んだブックマークを自分の Google スプレッドシートに保存します。","Only after you confirm will PageLodge save the selected bookmarks to your Google Sheet."],
    '确认后，页栈会在你的 Google 云端硬盘「PageLodge/Bookmarks」文件夹中创建同步表，保存所选书签。': ['確認後、Google ドライブの「PageLodge/Bookmarks」フォルダに同期用のシートを作成し、選択したブックマークを保存します。', 'Once you confirm, PageLodge will create a spreadsheet in the PageLodge/Bookmarks folder in Google Drive to save the selected bookmarks.'],
    '无法确认 Google 云端硬盘中的「PageLodge/Bookmarks」文件夹。请检查目录是否重复、已共享或不可写。': ['Google ドライブの「PageLodge/Bookmarks」フォルダを確認できません。重複や共有の有無、書き込み権限を確認してください。', 'Couldn’t verify the PageLodge/Bookmarks folder in Google Drive. Check for duplicate folders, sharing, and write access.'],
    '同步已暂停': ["同期を一時停止","Sync paused"],
    '请更新页栈后再同步。此版本无法读取新的数据格式，本机修改已保留。': ['同期を再開するには PageLodge を更新してください。このバージョンでは新しいデータ形式を読み込めません。変更は端末に保存されています。', 'Update PageLodge to resume syncing. This version can’t read the new data format. Your changes are saved on this device.'],
    '待同步': ["同期待ち","Sync pending"],
    '已同步': ["同期済み","Synced"],
    'Google 账号 {0}': ["Google アカウント {0}","Google account {0}"],
    '正在核对 Google 账号和表格…': ["Google アカウントとシートを確認しています…","Checking your Google account and sheet…"],
    '无法核对原表，已暂停同步。本机修改已保留。': ["元のシートを確認できないため同期を一時停止しました。変更は端末に保存されています。","Sync paused because the original sheet could not be verified. Your edits are saved locally."],
    '已开启 Google 同步，所选分类的修改会自动同步。': ["Google 同期が有効です。選択したカテゴリの変更は自動的に同期されます。","Google sync is on. Changes in selected categories will sync automatically."],
    '本机 {0} 条，云端 {1} 条，重复 {2} 条，合并后 {3} 条。重复网址保留云端名称和顺序。': ["この端末に {0} 件、クラウドに {1} 件、重複 {2} 件、統合後は {3} 件です。重複する URL はクラウドの名前と並び順を優先します。","On this device: {0}. In Google Sheets: {1}. Duplicates: {2}. After merging: {3}. Matching URLs keep the names and order in Google Sheets."],
    '确认后，Google 表格中将有 {0} 条书签。': ["確認すると、Google スプレッドシートのブックマークは {0} 件になります。","After confirmation, your Google Sheet will contain {0} bookmarks."],
    '请选择原来用于同步的 Google 账号。本机修改已保留。': ['同期に使用していた Google アカウントを選んでください。変更は端末に保存されています。', 'Choose the Google account you originally used for sync. Your changes are saved locally.'],
    'Google 授权未完成，请重试。': ['Google の認証が完了しませんでした。もう一度お試しください。', 'Google authorization didn’t finish. Please try again.'],
    '页栈的 Google 授权配置有误，请联系开发者。': ['PageLodge の Google 認証設定に問題があります。開発者にお問い合わせください。', 'Google authorization is misconfigured in PageLodge. Contact the developer.'],
    'Google 授权已取消或被拒绝。书签仍可在本机使用。': ['Google の認証がキャンセルまたは拒否されました。ブックマークはこの端末で引き続き使えます。', 'Google authorization was canceled or denied. You can still use your bookmarks on this device.'],
    '无法连接 Google 授权页，请检查网络后重试。': ['Google の認証ページに接続できません。ネットワークを確認して再試行してください。', 'Couldn’t reach the Google authorization page. Check your connection and try again.'],
    '浏览器无法打开 Google 授权窗口，请重试。': ['ブラウザで Google の認証ウィンドウを開けませんでした。もう一度お試しください。', 'Your browser couldn’t open the Google authorization window. Please try again.'],
    '请重新授权，允许页栈访问同步表格。': ['再認証して、同期用のシートへのアクセスを PageLodge に許可してください。', 'Authorize PageLodge again and allow access to your sync spreadsheet.'],
    'Google 授权已失效，请重新授权。本机修改已保留。': ['Google の認証が無効になりました。再認証してください。変更は端末に保存されています。', 'Google authorization expired. Authorize again. Your changes are saved locally.'],
    '无法验证 Google 授权结果，请重试。': ['Google の認証結果を確認できませんでした。もう一度お試しください。', 'Couldn’t verify Google’s authorization response. Please try again.'],
    '此浏览器不支持 Google 网页授权。书签仍可在本机使用。': ['このブラウザは Google のウェブ認証に対応していません。ブックマークはこの端末で引き続き使えます。', 'This browser doesn’t support Google web authorization. You can still use your bookmarks on this device.'],
    '请重新授权以恢复 Google 同步。本机修改已保留。': ['Google 同期を再開するには再認証してください。変更は端末に保存されています。', 'Authorize again to resume Google sync. Your changes are saved locally.'],
    '重启浏览器或授权到期后，需要重新授权才能继续同步。': ['ブラウザを再起動した後や認証の有効期限が切れた後は、同期を続けるために再認証が必要です。', 'To keep syncing, authorize again after restarting your browser or when authorization expires.'],
    '连接中断，请检查网络后重试。': ["接続が切れました。ネットワークを確認して再試行してください。","Connection interrupted. Check your network and try again."],
    '两边的修改有冲突，已暂停同步。本机和云端的数据均已保留。': ["変更が競合したため同期を一時停止しました。端末とクラウドのデータは保持されています。","Conflicting edits paused sync. Both local and remote data are preserved."],
    '旧版未保留这个分类上次同步的内容，无法自动比较。已保留两边的书签，请先取消勾选该分类。': ['旧バージョンにこのカテゴリの前回の同期内容が残っていないため、自動で比較できません。両方のブックマークは保持されています。まずこのカテゴリのチェックを外してください。', 'The previous version didn’t save a copy of this category at the last sync, so it can’t be compared automatically. Both copies are safe. Uncheck this category first.'],
    '处理同步冲突': ['同期の競合を解決', 'Resolve sync conflicts'],
    '另一台电脑把这条书签加入了同步分类。选「本机」会上传暂停期间的修改。': ['別の端末でこのブックマークが同期対象のカテゴリに追加されました。「この端末」を選ぶと、同期の停止中に加えた変更がアップロードされます。', 'Another device added this bookmark to a synced category. Choosing “This device” uploads the changes you made while sync was paused.'],
    '同步已暂停。请选择每项要保留的内容，也可以先批量选择，再逐项调整。': ['同期を一時停止しました。各項目で残す内容を選んでください。一括で選んだ後に個別に変更できます。', 'Sync is paused. Choose what to keep for each item. You can select one side for all items and then adjust individual choices.'],
    '全部选本机': ['すべてこの端末を選択', 'Select all local'],
    '全部选云端': ['すべてクラウドを選択', 'Select all cloud'],
    '本机': ['この端末', 'This device'],
    '云端': ['クラウド', 'Cloud'],
    '书签备注': ['ブックマークのメモ', 'Bookmark note'],
    '无备注': ['メモなし', 'No note'],
    '同一网址有不同备注，请选择要保留的内容。': ['同じ URL に異なるメモがあります。残す内容を選んでください。', 'The same URL has different notes. Choose which note to keep.'],
    '同步表中已有相同网址。合并后，这些书签在未勾选分类中的备注也会参与同步。': ['同期先に同じ URL があります。統合すると、未選択のカテゴリにある該当ブックマークのメモも同期されます。', 'Some URLs are already in the sheet. After merging, notes for those bookmarks will sync even from unchecked categories.'],
    '保存后，新勾选分类中的本机书签及备注将同步到 Google 表格。': ['保存すると、今回選択したカテゴリのブックマークとメモが Google スプレッドシートに同期されます。', 'When you save, local bookmarks and notes in newly selected categories will sync to Google Sheets.'],
    '删除与修改': ['削除と編集の競合', 'Delete or keep edits'],
    '删除分类与修改冲突': ['カテゴリの削除と編集の競合', 'Delete category or keep edits'],
    '移除分类入口与修改冲突': ['カテゴリからの削除と編集の競合', 'Remove from category or keep edits'],
    '确认删除所选的 {0} 项': ['選択した {0} 件を削除することを確認しました', 'I confirm deletion of the selected items ({0})'],
    '确认删除': ['削除する', 'Delete bookmark'],
    '保留修改': ['変更を残す', 'Keep changes'],
    '确认删除 {0} 条书签及其全部分类入口': ['ブックマーク {0} 件をすべてのカテゴリから削除することを確認しました', 'I confirm deletion of the selected bookmarks ({0}) from all categories'],
    '稍后处理': ['後で確認', 'Review later'],
    '应用选择': ['選択を適用', 'Apply choices'],
    '正在应用选择…': ['選択を適用中…', 'Applying choices…'],
    '已应用选择': ['選択を適用しました', 'Choices applied'],
    '未能应用选择，请重试。': ['選択を適用できませんでした。もう一度お試しください。', 'Couldn’t apply your choices. Please try again.'],
    '书签已变动，请重新核对冲突。': ['ブックマークが変更されました。競合をもう一度確認してください。', 'Bookmarks changed. Review the conflicts again.'],
    '恢复同步后，请核对两边的修改并选择要保留的内容。冲突项不会自动覆盖。': ['同期を再開したら、両方の変更を確認して残す内容を選んでください。競合する項目は自動で上書きされません。', 'After resuming sync, review both versions and choose what to keep. Conflicting edits won’t be overwritten automatically.'],
    '找到多个页栈同步表，已停止写入。请核对 Google 云端硬盘中的文件。': ["同期用のシートが複数あるため書き込みを停止しました。Google ドライブを確認してください。","Found multiple PageLodge sheets. Writes have stopped. Check the files in Google Drive."],
    '上次建表的结果尚未确认。请稍后重试，页栈不会重复建表。': ["前回のシート作成を確認できません。後で再試行してください。シートは重複して作成されません。","The last sheet creation is unconfirmed. Try again later. PageLodge won’t create a duplicate."],
    '书签或表格已变动，请重新连接并核对。': ["ブックマークまたはシートが変更されました。再接続して確認してください。","Bookmarks or the sheet changed. Reconnect and review again."],
    '立即同步': ["今すぐ同期","Sync now"],
    '重新授权': ["再認証","Authorize again"],
    '正在同步…': ["同期中…","Syncing…"],
    '修改已保存在本机，正在等待同步。': ["変更は端末に保存され、同期待ちです。","Your changes are saved locally and waiting to sync."],
    '正在保存同步设置…': ["同期設定を保存しています…","Saving sync settings…"],
    '离线': ["オフライン","Offline"],
    '开启 Google 同步': ['Google 同期を有効にする', 'Turn on Google sync'],
    '书签仅保存在本机。保存排序和分类设置不会开启同步。': ['ブックマークはこの端末だけに保存されます。並び順やカテゴリを設定しても同期は始まりません。', 'Bookmarks stay on this device. Saving your order and category preferences won’t turn on sync.'],
    '未能确认同步，请关闭后重新核对。本机书签仍可使用。': ['同期を確定できませんでした。閉じてからもう一度確認してください。端末のブックマークは引き続き使えます。', 'Couldn’t confirm sync. Close this dialog and review again. Your local bookmarks are still available.'],
    '修改已保存在本机，恢复联网后自动重试。': ['変更は端末に保存しました。オンラインに戻ると自動で再試行します。', 'Edits are saved on this device. Sync will retry when you’re back online.'],
    '当前离线，恢复联网后请重试。': ['オフラインです。オンラインに戻ったらもう一度お試しください。', 'You’re offline. Try again when you’re back online.'],
    '请至少选择一个要同步的分类。未选择时不会上传。': ['同期するカテゴリを選んでください。未選択の場合はアップロードしません。', 'Select at least one category to sync. Nothing will be uploaded without a selection.'],
    '当前没有书签。确认后，新添加的书签会自动参与同步。': ['ブックマークはまだありません。確定すると、追加したブックマークが自動で同期されます。', 'No bookmarks yet. Confirm to sync new bookmarks automatically.'],
    '创建并同步': ['作成して同期', 'Create and sync'],
    '使用已有书签': ['既存のブックマークを使う', 'Use existing bookmarks'],
    '开始同步': ['同期を開始', 'Start sync'],
    '确认合并': ['統合を確定', 'Confirm merge'],
    '取消连接': ['接続をキャンセル', 'Cancel connection'],
    '恢复同步': ['同期を再開', 'Resume sync'],
    '停止同步': ['同期を停止', 'Stop sync'],
    '已停止同步，书签和修改仍保存在本机。': ['同期を停止しました。ブックマークと変更は端末に残っています。', 'Sync stopped. Your bookmarks and edits are still on this device.'],
    "仅本次页面有效，无法保存偏好": ["設定を保存できません。このページでのみ有効です","Preferences apply to this page only. Saving failed."],
    "无法读取本机书签，请重新加载页面。": ["この端末のブックマークを読み込めませんでした。ページを再読み込みしてください。","Couldn’t load bookmarks on this device. Reload the page."],
    "保存失败，未写入本次修改。请重试。": ["変更を保存できませんでした。もう一度お試しください。","Couldn’t save your changes. Try again."],
    "其他标签页已更新书签，本次修改未保存。请核对后重试。": ["別のタブでブックマークが更新されたため、変更を保存できませんでした。内容を確認してからもう一度お試しください。","Bookmarks changed in another tab. Your changes weren’t saved. Check the latest version and try again."],
    "重新加载": ["再読み込み","Reload"],
    "已超过撤销时间": ["元に戻せる時間を過ぎました","The undo period has expired"],
    "还没有书签": ["ブックマークはまだありません","No bookmarks yet"],
    "添加第一条书签，或从设置中导入 Chrome 书签。": ["最初のブックマークを追加するか、設定から Chrome のブックマークを取り込んでください。","Add your first bookmark or import Chrome bookmarks from Settings."],
    "请先输入分类名称。": ["まずカテゴリ名を入力してください。","Enter a category name first."],
    "待整理": ["未整理","Unsorted"],
    "右键或按 Shift + F10 管理书签": ["右クリックまたは Shift + F10 でブックマークを管理","Right-click or press Shift + F10 to manage this bookmark"],
    "添加书签": ["ブックマークを追加","Add bookmark"],
    "收藏到页栈": ["PageLodge に保存","Save to PageLodge"],
    "未能取得网页地址，请回到原网页重新收藏。": ["URLを取得できませんでした。元のページからもう一度保存してください。","Couldn’t get the URL. Return to the original page and try again."],
    "拖动标题调整分类顺序": ["ドラッグしてカテゴリを並べ替え","Drag to reorder categories"],
    "添加到此分类": ["このカテゴリに追加","Add to this category"],
    "管理分类": ["カテゴリを管理","Manage category"],
    "添加第一条书签": ["最初のブックマークを追加","Add your first bookmark"],
    "我的书签": ["マイブックマーク","My bookmarks"],
    "全部": ["すべて","All"],
    "推荐": ["おすすめ","Recommended"],
    "新建分类": ["新しいカテゴリ","New category"],
    "没有匹配的书签": ["該当するブックマークはありません","No matching bookmarks"],
    "本地模式": ["ローカル","Local mode"],
    "所有分类都已有这个网址": ["すべてのカテゴリにこのURLがあります","This URL is in every category"],
    "添加副本": ["別のカテゴリにも追加","Add a copy"],
    "各分类共用名称、网址、备注和图标，排列顺序各自独立。仅列出还没有这个网址的分类。": ["名前・URL・メモ・アイコンは共通で、並び順はカテゴリごとに管理します。このURLがないカテゴリのみ表示しています。","Copies share the name, URL, note and icon. Each category has its own order. Only categories without this URL are shown."],
    "目标分类": ["追加先のカテゴリ","Destination category"],
    "请选择尚无这个网址的其他分类。": ["このURLがない別のカテゴリを選んでください。","Choose a category without this URL."],
    "已添加副本到「{0}」": ["「{0}」にも追加しました","Added a copy to “{0}”"],
    "编辑书签": ["ブックマークを編集","Edit bookmark"],
    "{0}共用名称、网址和备注。": ["{0}で名前、URL、メモを共有しています。","The name, URL and note are shared across {0}. "],
    "这条书签也在已勾选的分类中，从任一入口改名或改网址都会参与同步。": ["同期対象のカテゴリにもあるため、どこで変更しても名前とURLが同期されます。","This bookmark also belongs to a synced category. Changes from any copy will sync. "],
    "更换分类只移动当前入口。": ["カテゴリの変更はこの項目だけに適用されます。","Changing the category moves only this copy."],
    "网址": ["URL","URL"],
    "名称": ["名前","Name"],
    "例如 example.com": ["例 example.com","e.g. example.com"],
    "留空时使用网站域名": ["空欄の場合はドメイン名を使用","Leave blank to use the domain"],
    "所属分类": ["カテゴリ","Category"],
    "请填写有效的网页地址，支持 HTTP 和 HTTPS。": ["有効なHTTPまたはHTTPSのURLを入力してください。","Enter a valid HTTP or HTTPS URL."],
    "如需在其他分类中使用，请从「{0}」添加副本。": ["他のカテゴリには「{0}」から追加してください。","To use it elsewhere, add a copy of “{0}”."],
    "请检查输入的网址。": ["URLを確認してください。","Check the URL."],
    "该网址已存在于{0}。": ["このURLはすでに{0}にあります。","This URL is already in {0}. "],
    "这个分类已包含该书签，请选择其他分类。": ["このカテゴリにはすでに登録されています。別のカテゴリを選んでください。","This category already has the bookmark. Choose another."],
    "书签已更新": ["ブックマークを更新しました","Bookmark updated"],
    "已添加副本，沿用原书签名称": ["元の名前で追加しました","Copy added with the original name"],
    "书签已添加": ["ブックマークを追加しました","Bookmark added"],
    "重命名分类": ["カテゴリ名を変更","Rename category"],
    "例如 资料查阅": ["例 参考資料","e.g. Reference"],
    "请填写分类名称。": ["カテゴリ名を入力してください。","Enter a category name."],
    "已有同名分类，请换一个名称。": ["同じ名前のカテゴリがあります。別の名前を入力してください。","That category already exists. Choose another name."],
    "分类名称已更新": ["カテゴリ名を変更しました","Category renamed"],
    "已新建分类": ["カテゴリを作成しました","Category created"],
    "请先新建一个分类，再移除最后一个分类": ["最後のカテゴリを削除する前に、新しいカテゴリを作成してください","Create another category before removing the last one"],
    "删除分类": ["カテゴリを削除","Delete category"],
    "确定删除「{0}」吗？": ["「{0}」を削除しますか？","Delete “{0}”?"],
    "将其中的 {0} 条书签移到": ["ブックマーク{0}件の移動先","Move bookmarks ({0}) to"],
    "请选择其他分类来接收书签。": ["移動先のカテゴリを選んでください。","Choose a destination category."],
    "分类已删除": ["カテゴリを削除しました","Category deleted"],
    "确认删除分类": ["削除する","Delete category"],
    "{0} 条重复书签将自动合并，保留目标分类中的原位置。": ["重複する{0}件は移動先の位置を保ってまとめます。","Duplicates merged in place: {0}. "],
    "{0} 条书签将按原顺序追加到末尾。": ["残りの{0}件は元の順序で末尾に追加します。","Appended in the original order: {0}."],
    "已导入 {0} 条书签": ["ブックマークを{0}件取り込みました","Bookmarks imported: {0}"],
    "显示江南水乡插画": ["江南の水郷の風景を表示","Show the waterside landscape"],
    "插画动效": ["風景のアニメーション","Landscape animation"],
    "静态原画": ["静止画","Still"],
    "飞燕与水纹": ["ツバメと波紋","Birds & ripples"],
    "加上摇橹": ["舟も動かす","Add rowing"],
    "紧凑书签": ["ブックマークをコンパクトに表示","Compact bookmarks"],
    "同步": ["同期","Sync"],
    "导入 Chrome 书签": ["Chrome ブックマークを取り込む","Import Chrome bookmarks"],
    "暂无书签": ["ブックマークはありません","No bookmarks"],
    "、": ["、",", "],
    "{0} 条": ["{0}件","{0}"],
    "仅从「{0}」移除": ["「{0}」からのみ削除","Remove from “{0}” only"],
    "已从「{0}」移除「{1}」": ["「{0}」から「{1}」を削除しました","Removed “{1}” from “{0}”"],
    "书签已删除，无法恢复此分类中的副本": ["ブックマークが削除されたため、このカテゴリに復元できません。","This bookmark was deleted and can’t be restored to this category."],
    "除了「{0}」，以下分类也在使用「{1}」。": ["「{1}」は「{0}」のほか、次のカテゴリでも使われています。","“{1}” is in “{0}” and the following categories."],
    "“同时删除”会从全部 {0} 个分类中删除这条书签。两种操作均可在 7 秒内撤销。": ["「すべて削除」を選ぶと、{0} 個すべてのカテゴリから削除されます。どちらの操作も 7 秒以内なら元に戻せます。","“Delete everywhere” removes this bookmark from all {0} categories. You can undo either action within 7 seconds."],
    "同时删除": ["すべて削除","Delete everywhere"],
    "全都不删除": ["削除しない","Keep all"],
    "已将「{0}」移至回收站": ["「{0}」をゴミ箱に移動しました","Moved “{0}” to Trash"],
    "回收站": ["ゴミ箱","Trash"],
    "回收站是空的": ["ゴミ箱は空です","Trash is empty"],
    "立刻马上清理": ["今すぐ空にする","Empty Trash now"],
    "手动清空后无法恢复。": ["手動で空にすると元に戻せません。","Emptying Trash is permanent."],
    "每天首次打开页栈时，自动清除已删除超过 15 天的内容。": ["毎日最初にPageLodgeを開いたときに、削除から15日を過ぎた項目を自動的に消去します。","The first time you open PageLodge each day, items deleted more than 15 days ago are permanently removed."],
    "删除于 {0}": ["削除日 {0}","Deleted {0}"],
    "恢复到 {0}": ["復元先 {0}","Restore to {0}"],
    "恢复": ["復元","Restore"],
    "恢复「{0}」": ["「{0}」を復元","Restore “{0}”"],
    "已恢复「{0}」": ["「{0}」を復元しました","Restored “{0}”"],
    "返回设置": ["設定に戻る","Back to settings"],
    "这条记录已不在回收站中": ["この項目はすでにゴミ箱にありません","This item is no longer in Trash."],
    "回收站清理失败，下次打开时重试。": ["ゴミ箱の整理に失敗しました。次回起動時に再試行します。","Couldn’t clean up Trash. PageLodge will try again next time you open it."],
    "原分类已删除，无法恢复到原位置": ["元のカテゴリが削除されたため、復元できません","The original category no longer exists"],
    "已撤销删除": ["削除を取り消しました","Deletion undone"],
    "清空搜索后即可折叠分类": ["検索をクリアするとカテゴリを折りたためます","Clear the search to collapse categories"],
    "上移分类": ["上に移動","Move category up"],
    "下移分类": ["下に移動","Move category down"],
    "删除书签": ["ブックマークを削除","Delete bookmark"],
    "目标分类已有这个网址，书签保留在原位": ["移動先に同じURLがあるため、移動しませんでした","This URL is already there. The bookmark has not moved."],
    "已调整顺序": ["並び順を変更しました","Order updated"],
    // 同步设置
    '同步设置': ['同期設定', 'Sync settings'],
    '分类和书签的显示顺序': ['カテゴリとブックマークの表示順', 'Category and bookmark order'],
    '共享排序': ['並び順を共有', 'Shared order'],
    '同步已勾选分类和分类内的书签顺序': ['選んだカテゴリとその中のブックマークの順序を同期', 'Sync the order of selected categories and their bookmarks.'],
    '本机独立排序': ['この端末だけ', 'Local order'],
    '分类和书签的顺序只保存在这台设备': ['カテゴリとブックマークの順序をこの端末だけに保存', 'Keep both orders on this device only.'],
    '同步分类': ['同期するカテゴリ', 'Categories to sync'],
    '取消勾选会保留已有数据，停止同步该分类、入口和排序。若书签也在已勾选的分类中，名称、网址和备注仍会同步。': ['チェックを外すと、データは残りますが、そのカテゴリと中の項目、並び順の同期は止まります。選択中のカテゴリにもあるブックマークは、名前、URL、メモの同期を続けます。', 'Uncheck a category to keep its data and stop syncing its entries and order. A bookmark that also appears in a selected category will still sync its name, URL and note.'],
    '同步设置已保存在本机': ['同期設定をこの端末に保存しました', 'Sync settings saved on this device'],
    '保存设置': ['設定を保存', 'Save settings'],
    '已选 {0} / {1}': ['{0} / {1} 選択中', '{0} of {1} selected'],
  });
})();
