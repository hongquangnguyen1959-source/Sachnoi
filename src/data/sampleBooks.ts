import type { BookItem, VoiceProfile } from "../types";

export const HERO_DESK_IMAGE =
  "/src/assets/images/hero_reading_desk_1796920329171.jpg";
export const STUDIO_MIC_IMAGE =
  "/src/assets/images/narrator_studio_1796920330905.jpg";

export const VOICE_PROFILES: VoiceProfile[] = [
  {
    id: "male",
    name: "Nam Minh",
    genderLabel: "Giọng Nam",
    timbre: "Trầm ấm · Rõ chữ · Chuẩn sách nói",
    description:
      "Chất giọng nam trầm ấm, vang rõ từng âm tiết và ngắt nhịp mạch lạc chuẩn phong cách đọc sách nói chuyên nghiệp, dễ tập trung trong thời gian dài.",
    bestFor: "Sách tư duy, phát triển bản thân, lịch sử, triết học và kinh tế",
    sampleText:
      "Xin chào, tôi là Nam Minh. Tất cả như minh chứng cho một hành trình thành công, khiến ai nhìn vào cũng thốt lên thán phục.",
  },
  {
    id: "female",
    name: "Hoài My",
    genderLabel: "Giọng Nữ",
    timbre: "Ấm áp · Truyền cảm · Tự nhiên",
    description:
      "Chất giọng nữ miền Bắc nhẹ nhàng, phát âm chuẩn xác và nhấn nhá tinh tế theo từng dấu câu, mang lại cảm giác thư thái như nghe kể chuyện trực tiếp.",
    bestFor: "Tiểu thuyết, tản văn, hồi ký và sách nghệ thuật sống",
    sampleText:
      "Xin chào, tôi là Hoài My. Hãy thả lỏng đôi mắt và để từng trang sách dẫn lối bạn đi qua những câu chuyện thật dịu êm hôm nay.",
  },
];

export const READING_STYLES = [
  {
    id: "natural" as const,
    label: "Tự nhiên",
    description: "Nhịp kể cân bằng, gần gũi như giao tiếp đời thường",
  },
  {
    id: "warm" as const,
    label: "Truyền cảm",
    description: "Ngữ điệu giàu cảm xúc, phù hợp truyện ngắn và tiểu thuyết",
  },
  {
    id: "calm" as const,
    label: "Thư thái",
    description: "Âm sắc êm dịu, chậm rãi thích hợp nghe trước giờ nghỉ",
  },
];

export const SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];

function buildBook(
  id: string,
  title: string,
  author: string,
  coverUrl: string,
  rawSegments: Array<{ pageNumber: number; text: string; isHeading?: boolean }>,
): BookItem {
  const segments = rawSegments.map((item, idx) => ({
    id: `${id}-seg-${idx}`,
    index: idx,
    pageNumber: item.pageNumber,
    text: item.text,
    isHeading: item.isHeading,
  }));

  const totalWords = segments.reduce(
    (sum, seg) => sum + seg.text.split(/\s+/).filter(Boolean).length,
    0,
  );
  const totalPages = Math.max(...segments.map((s) => s.pageNumber), 1);
  const estimatedMinutes = Math.max(1, Math.round(totalWords / 155));

  return {
    id,
    title,
    author,
    totalPages,
    totalWords,
    estimatedMinutes,
    coverUrl,
    isSample: true,
    hasPdfBinary: false,
    createdAt: Date.now() - 86400000,
    lastSegmentIndex: 0,
    segments,
  };
}

export const SAMPLE_BOOKS: BookItem[] = [
  buildBook(
    "sample-gio-lanh-dau-mua",
    "Gió Lạnh Đầu Mùa",
    "Thạch Lam",
    "/src/assets/images/cover_gio_lanh_1796920327992.jpg",
    [
      {
        pageNumber: 1,
        text: "Chương Một: Buổi Sáng Chớm Đông",
        isHeading: true,
      },
      {
        pageNumber: 1,
        text: "Buổi sáng hôm nay, mùa đông đột nhiên đến, không báo cho biết trước. Vừa mới ngày hôm qua trời hãy còn nắng ấm và hanh, cái nắng về cuối tháng Mười làm nứt nẻ đất ruộng và làm giòn khô những chiếc lá rơi.",
      },
      {
        pageNumber: 1,
        text: "Thế mà qua một đêm mưa rào, trời bỗng đổi gió bấc, rồi cái lạnh ở đâu đến làm cho người ta tưởng đang ở giữa mùa đông rét mướt. Sơn tung chăn tỉnh dậy, nhưng không bước xuống giường ngay như mọi khi, còn ngồi thu tay vào trong bọc, bên cạnh đứa em bé vẫn nắm tay ngủ kỹ.",
      },
      {
        pageNumber: 1,
        text: "Chị Sơn và mẹ Sơn đã trở dậy, đang ngồi quạt hỏa lò để pha nước chè uống. Sơn nhận thấy mọi người đã mặc áo rét cả rồi. Nhìn ra ngoài sân, Sơn thấy đất khô trắng, luôn luôn cơn gió vi vu làm bốc lên những màn bụi nhỏ, thổi lăn những cái lá khô lạo xạo.",
      },
      {
        pageNumber: 2,
        text: "Bầu trời không u ám, toàn một màu trắng đục. Những cây lan trong chậu, lá rung động và hình như sắc lá muốn tái đi vì rét. Sơn nghe thấy mẹ nói với vú già rằng gió bấc thổi mạnh quá, mùa đông năm nay hẳn sẽ đến sớm và lạnh lâu.",
      },
      {
        pageNumber: 2,
        text: "Đợi một lát, Sơn bước xuống giường, xỏ chân vào đôi dép rồi chạy lại gần bếp than hồng. Hơi ấm tỏa ra dịu dàng từ chiếc hỏa lò đất nung khiến đôi bàn tay nhỏ bé nhanh chóng mềm lại. Ngoài hiên, tiếng chim sẻ ríu rít chuyền cành trong làn sương mỏng.",
      },
      {
        pageNumber: 3,
        text: "Chương Hai: Chiếc Áo Bông Cũ",
        isHeading: true,
      },
      {
        pageNumber: 3,
        text: "Mẹ Sơn mở chiếc hòm gỗ sơn son, lấy ra những bộ áo ấm đã gấp gọn từ cuối xuân năm trước. Mùi băng phiến thoang thoảng hòa cùng mùi vải bông mới phơi nắng, gợi nhớ bao buổi chiều êm đềm nơi phố huyện nhỏ bé.",
      },
      {
        pageNumber: 3,
        text: "Ở ngoài đầu chợ, lũ trẻ con hàng xóm vẫn đứng tụm năm tụm ba dưới mái hiên tránh gió. Nhìn thấy Sơn mặc chiếc áo dạ chỉ đỏ mới tinh, chúng reo lên thích thú, đôi mắt sáng rỡ giữa buổi sáng se sắt hơi sương.",
      },
    ],
  ),
  buildBook(
    "sample-nghe-thuat-tinh-lang",
    "Nghệ Thuật Của Sự Tĩnh Lặng",
    "Văn Thanh Biên Tập",
    "/src/assets/images/cover_song_cham_1796920328035.jpg",
    [
      {
        pageNumber: 1,
        text: "Lời Mở Đầu: Lắng Nghe Nhịp Thở Của Trang Sách",
        isHeading: true,
      },
      {
        pageNumber: 1,
        text: "Giữa một ngày dài ngập tràn thông báo và những màn hình sáng rực, việc khép lại đôi mắt để lắng nghe một giọng đọc ấm áp giống như bước vào một căn phòng ngập nắng chiều. Ở đó, thời gian không còn vội vã trôi qua từng giây.",
      },
      {
        pageNumber: 1,
        text: "Đọc sách bằng đôi tai không làm mất đi vẻ đẹp của văn chương; trái lại, nó trả lại cho ngôn từ nhịp điệu vốn có thuở ban sơ. Trước khi có chữ in, mọi sử thi và câu chuyện đẹp nhất của nhân loại đều được lưu truyền bằng giọng nói.",
      },
      {
        pageNumber: 2,
        text: "Phần Một: Không Gian Cho Tâm Trí Nghỉ Ngơi",
        isHeading: true,
      },
      {
        pageNumber: 2,
        text: "Một ấm trà nóng bên cửa sổ, một cuốn sách PDF bạn đã lưu từ lâu nhưng chưa kịp mở ra, và khoảng ba mươi phút yên bình mỗi tối. Chỉ cần bấy nhiêu thôi cũng đủ biến những khoảng thời gian rời rạc thành hành trình tri thức trọn vẹn.",
      },
      {
        pageNumber: 2,
        text: "Khi tâm trí thôi phải chạy đua cùng ánh sáng xanh, từng ý tưởng trong sách có đủ khoảng lặng để lắng xuống. Bạn sẽ bất ngờ nhận ra mình nhớ lâu hơn, cảm nhận sâu hơn những chi tiết tưởng chừng rất nhỏ.",
      },
      {
        pageNumber: 3,
        text: "Hãy thử điều chỉnh tốc độ giọng đọc theo nhịp riêng của bạn: chậm rãi một chút với những trang tản văn giàu hình ảnh, hoặc nhanh hơn đôi phần khi ôn lại tài liệu nghiên cứu và giáo trình dài.",
      },
    ],
  ),
];
