`timescale 1ns / 1ps

module axis_frame_packager #(
    parameter AXI_CLK_FREQ_MHZ = 100,
    parameter PREPEND_HEADER   = 1,
    parameter PIXEL_WORDS      = 256000 // (1280 * 800) / 4 bytes per 32-bit beat
)(
    input  wire        axi_aclk,
    input  wire        axi_aresetn,

    input  wire [17:0] fifo_rd_data,  // [17]=sof, [16]=eol, [15:0]=pixel_pair
    input  wire        fifo_empty,
    output wire        fifo_rd_en,

    input  wire        ecc_err_flag,
    input  wire        crc_err_flag,
    input  wire        fifo_ovf_flag,

    output reg  [31:0] m_axis_tdata,
    output wire [3:0]  m_axis_tkeep,
    output reg         m_axis_tvalid,
    input  wire        m_axis_tready,
    output reg         m_axis_tlast,
    output reg         m_axis_tuser
);

    assign m_axis_tkeep = 4'b1111;

    reg [7:0]  us_div_cnt;
    reg [63:0] timestamp_us;
    reg [63:0] latched_ts_us;
    reg [31:0] frame_id;
    reg [18:0] word_cnt;

    always @(posedge axi_aclk or negedge axi_aresetn) begin
        if (!axi_aresetn) begin
            us_div_cnt   <= 8'd0;
            timestamp_us <= 64'd0;
        end else if (us_div_cnt == AXI_CLK_FREQ_MHZ - 1) begin
            us_div_cnt   <= 8'd0;
            timestamp_us <= timestamp_us + 64'd1;
        end else begin
            us_div_cnt <= us_div_cnt + 8'd1;
        end
    end

    localparam [2:0] ST_WAIT_SOF = 3'd0,
                     ST_HDR_0    = 3'd1,
                     ST_HDR_1    = 3'd2,
                     ST_HDR_2    = 3'd3,
                     ST_HDR_3    = 3'd4,
                     ST_PACK_LO  = 3'd5,
                     ST_PACK_HI  = 3'd6;

    reg [2:0]  state;
    reg [15:0] lower_pixel_pair;
    reg        first_word_flag;
    reg        fifo_data_valid;

    wire axis_handshake = (!m_axis_tvalid || m_axis_tready);
    wire need_fifo_word = (state == ST_WAIT_SOF) || (state == ST_PACK_LO) || (state == ST_PACK_HI);

    assign fifo_rd_en = (!fifo_empty) && axis_handshake && need_fifo_word;

    always @(posedge axi_aclk or negedge axi_aresetn) begin
        if (!axi_aresetn) begin
            state            <= ST_WAIT_SOF;
            m_axis_tdata     <= 32'd0;
            m_axis_tvalid    <= 1'b0;
            m_axis_tlast     <= 1'b0;
            m_axis_tuser     <= 1'b0;
            frame_id         <= 32'd0;
            latched_ts_us    <= 64'd0;
            lower_pixel_pair <= 16'd0;
            first_word_flag  <= 1'b0;
            fifo_data_valid  <= 1'b0;
            word_cnt         <= 19'd0;
        end else begin
            fifo_data_valid <= fifo_rd_en;

            if (m_axis_tvalid && m_axis_tready) begin
                m_axis_tvalid <= 1'b0;
                m_axis_tlast  <= 1'b0;
                m_axis_tuser  <= 1'b0;
            end

            if (axis_handshake) begin
                case (state)
                    ST_WAIT_SOF: begin
                        if (fifo_data_valid && fifo_rd_data[17]) begin
                            latched_ts_us    <= timestamp_us;
                            frame_id         <= frame_id + 32'd1;
                            lower_pixel_pair <= fifo_rd_data[15:0];
                            first_word_flag  <= 1'b1;
                            word_cnt         <= 19'd0;
                            state            <= (PREPEND_HEADER != 0) ? ST_HDR_0 : ST_PACK_HI;
                        end
                    end

                    ST_HDR_0: begin
                        m_axis_tdata    <= frame_id;
                        m_axis_tvalid   <= 1'b1;
                        m_axis_tuser    <= 1'b1;
                        first_word_flag <= 1'b0;
                        state           <= ST_HDR_1;
                    end

                    ST_HDR_1: begin
                        m_axis_tdata  <= latched_ts_us[31:0];
                        m_axis_tvalid <= 1'b1;
                        state         <= ST_HDR_2;
                    end

                    ST_HDR_2: begin
                        m_axis_tdata  <= latched_ts_us[63:32];
                        m_axis_tvalid <= 1'b1;
                        state         <= ST_HDR_3;
                    end

                    ST_HDR_3: begin
                        m_axis_tdata  <= {29'd0, fifo_ovf_flag, crc_err_flag, ecc_err_flag};
                        m_axis_tvalid <= 1'b1;
                        state         <= ST_PACK_HI;
                    end

                    ST_PACK_LO: begin
                        if (fifo_data_valid) begin
                            lower_pixel_pair <= fifo_rd_data[15:0];
                            if (fifo_rd_data[17]) begin
                                latched_ts_us   <= timestamp_us;
                                frame_id        <= frame_id + 32'd1;
                                first_word_flag <= 1'b1;
                                word_cnt        <= 19'd0;
                                state           <= (PREPEND_HEADER != 0) ? ST_HDR_0 : ST_PACK_HI;
                            end else begin
                                state <= ST_PACK_HI;
                            end
                        end
                    end

                    ST_PACK_HI: begin
                        if (fifo_data_valid) begin
                            m_axis_tdata    <= {fifo_rd_data[15:0], lower_pixel_pair};
                            m_axis_tvalid   <= 1'b1;
                            m_axis_tuser    <= first_word_flag;
                            first_word_flag <= 1'b0;
                            if (word_cnt == PIXEL_WORDS - 1) begin
                                m_axis_tlast <= 1'b1;
                                word_cnt     <= 19'd0;
                                state        <= ST_WAIT_SOF;
                            end else begin
                                m_axis_tlast <= 1'b0;
                                word_cnt     <= word_cnt + 19'd1;
                                state        <= ST_PACK_LO;
                            end
                        end
                    end

                    default: state <= ST_WAIT_SOF;
                endcase
            end
        end
    end

endmodule
